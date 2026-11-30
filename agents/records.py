"""취소 기록 · 상대 · 벌칙 · 그룹 취소 제안 저장소 (SQLite, 표준 라이브러리).

저장하는 것은 사용자가 '확정'한 취소 기록과, 직접 만든 그룹 제안뿐이다.
심사 입력(취소 사유 원문 등)은 저장하지 않는다.

- 사용자 구분: 로그인 대신 브라우저마다 만든 기록 열쇠(owner key)를 쓴다.
- 상대: 별칭과 별개인 고유 ID(contact_id)로 관리한다.
- 같은 약속(appointment_id)과 상대 조합의 기록은 한 번만 생긴다 (UNIQUE).
- 벌칙: 같은 상대에게 누적 2회 → '커피 사기', 3회 → '밥 사기'. 각 단계 처음 도달할 때 한 번만 발급.
- 그룹 제안: 참가자 한 명당 응답 한 건. 철회·만료·재발급으로 무효가 된 링크는 응답을 받지 않는다.
"""

import os
import re
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

DB_PATH = Path(os.environ.get("PBA_DB_PATH") or Path(__file__).resolve().parent.parent / "data" / "pba.sqlite3")
_LOCK = threading.Lock()

PENALTIES = {2: "커피 사기", 3: "밥 사기"}
KIND_LABELS = {"cancel": "약속 취소", "group_cancel": "전체 약속 취소", "self_leave": "본인 참석 취소"}
OWNER_RE = re.compile(r"^[a-f0-9]{32}$")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,64}$")

SCHEMA = """
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, alias TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_contacts_owner ON contacts(owner);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, appointment_id TEXT NOT NULL, contact_id TEXT NOT NULL,
  kind TEXT NOT NULL, appt_label TEXT, appt_datetime TEXT, created_at TEXT NOT NULL,
  UNIQUE(owner, appointment_id, contact_id));
CREATE TABLE IF NOT EXISTS penalties (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, contact_id TEXT NOT NULL, level INTEGER NOT NULL,
  title TEXT NOT NULL, status TEXT NOT NULL DEFAULT '미이행', record_id TEXT, issued_at TEXT NOT NULL,
  done_at TEXT, seen INTEGER NOT NULL DEFAULT 0,
  UNIQUE(owner, contact_id, level));
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, appointment_id TEXT NOT NULL,
  appt_label TEXT, appt_datetime TEXT, public_reason TEXT, proposal_type TEXT NOT NULL,
  new_schedule TEXT, deadline TEXT NOT NULL, withdrawn INTEGER NOT NULL DEFAULT 0,
  finalized TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY, proposal_id TEXT NOT NULL, contact_id TEXT NOT NULL, alias TEXT NOT NULL,
  response TEXT, responded_at TEXT);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY, participant_id TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
"""


class StoreError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _id(n=12):
    return secrets.token_urlsafe(n)


@contextmanager
def _db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _LOCK:
        con = sqlite3.connect(DB_PATH, timeout=10)
        con.row_factory = sqlite3.Row
        try:
            con.executescript(SCHEMA)
            yield con
            con.commit()
        except Exception:
            con.rollback()
            raise
        finally:
            con.close()


def new_owner():
    return secrets.token_hex(16)


def check_owner(owner):
    if not isinstance(owner, str) or not OWNER_RE.match(owner):
        raise StoreError("기록 열쇠가 올바르지 않습니다.")
    return owner


def _clean_alias(alias):
    alias = re.sub(r"\s+", " ", str(alias or "")).strip()[:20]
    if not alias:
        raise StoreError("상대 별칭을 입력해 주세요.")
    return alias


# ---------------- 상대 ----------------

def create_contact(owner, alias):
    check_owner(owner)
    alias = _clean_alias(alias)
    cid = "c_" + _id(8)
    with _db() as con:
        con.execute("INSERT INTO contacts VALUES (?,?,?,?)", (cid, owner, alias, _now()))
    return {"id": cid, "alias": alias}


def _resolve_contacts(con, owner, items):
    """[{contact_id} | {alias}] → 기존 상대 확인 또는 새 상대 생성. 중복 제거."""
    out, seen = [], set()
    for it in items or []:
        cid = (it or {}).get("contact_id")
        if cid:
            row = con.execute("SELECT id, alias FROM contacts WHERE id=? AND owner=?", (cid, owner)).fetchone()
            if not row:
                raise StoreError("선택한 상대를 찾을 수 없습니다.")
        else:
            alias = _clean_alias((it or {}).get("alias"))
            cid = "c_" + _id(8)
            con.execute("INSERT INTO contacts VALUES (?,?,?,?)", (cid, owner, alias, _now()))
            row = {"id": cid, "alias": alias}
        if row["id"] not in seen:
            seen.add(row["id"])
            out.append({"id": row["id"], "alias": row["alias"]})
    return out


# ---------------- 취소 기록 · 벌칙 ----------------

def _record(con, owner, appointment_id, contact, kind, appt_label, appt_datetime):
    """기록 1건 생성(이미 있으면 그대로) 후 새로 발급된 벌칙 목록을 돌려준다."""
    cur = con.execute(
        "INSERT OR IGNORE INTO records VALUES (?,?,?,?,?,?,?,?)",
        ("r_" + _id(8), owner, appointment_id, contact["id"], kind, appt_label, appt_datetime, _now()))
    created = cur.rowcount == 1
    count = con.execute("SELECT COUNT(*) FROM records WHERE owner=? AND contact_id=?",
                        (owner, contact["id"])).fetchone()[0]
    issued = []
    for level, title in PENALTIES.items():
        if count >= level:
            c2 = con.execute(
                "INSERT OR IGNORE INTO penalties (id, owner, contact_id, level, title, issued_at) VALUES (?,?,?,?,?,?)",
                ("p_" + _id(8), owner, contact["id"], level, title, _now()))
            if c2.rowcount == 1:
                issued.append({"contact_id": contact["id"], "alias": contact["alias"], "title": title, "count": count})
    return created, issued


def confirm_cancel(owner, appointment_id, contacts, kind="cancel", appt_label="", appt_datetime=""):
    """실제 취소 확정. contacts: [{contact_id} | {alias}]"""
    check_owner(owner)
    if not isinstance(appointment_id, str) or not ID_RE.match(appointment_id):
        raise StoreError("약속 번호가 올바르지 않습니다.")
    if kind not in KIND_LABELS:
        raise StoreError("기록 종류가 올바르지 않습니다.")
    if not contacts:
        raise StoreError("취소로 영향을 받은 상대를 한 명 이상 선택해 주세요.")
    with _db() as con:
        people = _resolve_contacts(con, owner, contacts)
        created_n, issued = 0, []
        for p in people:
            created, new = _record(con, owner, appointment_id, p, kind, str(appt_label)[:40], str(appt_datetime)[:20])
            created_n += created
            issued += new
    return {"created": created_n, "duplicates": len(people) - created_n, "issued_penalties": issued,
            "contacts": people}


def ledger(owner):
    check_owner(owner)
    with _db() as con:
        contacts = [dict(r) for r in con.execute(
            "SELECT c.id, c.alias, c.created_at, COUNT(r.id) AS count FROM contacts c "
            "LEFT JOIN records r ON r.contact_id=c.id AND r.owner=c.owner WHERE c.owner=? "
            "GROUP BY c.id ORDER BY count DESC, c.created_at", (owner,))]
        penalties = [dict(r) for r in con.execute(
            "SELECT p.*, c.alias FROM penalties p JOIN contacts c ON c.id=p.contact_id "
            "WHERE p.owner=? ORDER BY p.issued_at DESC", (owner,))]
        records = [dict(r) for r in con.execute(
            "SELECT r.*, c.alias FROM records r JOIN contacts c ON c.id=r.contact_id "
            "WHERE r.owner=? ORDER BY r.created_at DESC LIMIT 200", (owner,))]
    for r in records:
        r["kind_label"] = KIND_LABELS.get(r["kind"], r["kind"])
    by_contact = {}
    for p in penalties:
        by_contact.setdefault(p["contact_id"], []).append(p)
    for c in contacts:
        c["penalties"] = by_contact.get(c["id"], [])
    unseen = [p for p in penalties if not p["seen"]]
    return {"contacts": contacts, "penalties": penalties, "records": records,
            "pending": sum(1 for p in penalties if p["status"] == "미이행"), "alerts": unseen}


def set_penalty_status(owner, penalty_id, status):
    check_owner(owner)
    if status not in ("미이행", "완료"):
        raise StoreError("벌칙 상태가 올바르지 않습니다.")
    with _db() as con:
        cur = con.execute("UPDATE penalties SET status=?, done_at=?, seen=1 WHERE id=? AND owner=?",
                          (status, _now() if status == "완료" else None, penalty_id, owner))
        if cur.rowcount != 1:
            raise StoreError("벌칙을 찾을 수 없습니다.", 404)
    return {"ok": True}


def mark_alerts_seen(owner):
    check_owner(owner)
    with _db() as con:
        con.execute("UPDATE penalties SET seen=1 WHERE owner=?", (owner,))
    return {"ok": True}


# ---------------- 그룹 취소 제안 ----------------

def _status(con, prop):
    parts = [dict(r) for r in con.execute(
        "SELECT p.id, p.contact_id, p.alias, p.response, p.responded_at, "
        "(SELECT token FROM tokens t WHERE t.participant_id=p.id AND t.revoked=0 ORDER BY created_at DESC LIMIT 1) AS token "
        "FROM participants p WHERE p.proposal_id=? ORDER BY rowid", (prop["id"],))]
    agree = sum(p["response"] == "agree" for p in parts)
    disagree = sum(p["response"] == "disagree" for p in parts)
    waiting = len(parts) - agree - disagree
    expired = datetime.now() > datetime.strptime(prop["deadline"], "%Y-%m-%d %H:%M:%S")
    if prop["withdrawn"]:
        state = "철회"
    elif disagree:
        state = "합의 불성립"
    elif agree == len(parts):
        state = "동의 완료"
    elif expired:
        state = "만료"
    else:
        state = "진행 중"
    return parts, {"agree": agree, "disagree": disagree, "waiting": waiting}, state


def _proposal_out(con, prop, with_tokens=True):
    parts, counts, state = _status(con, prop)
    if not with_tokens:
        for p in parts:
            p.pop("token", None)
    return {**{k: prop[k] for k in prop.keys()}, "participants": parts, "counts": counts, "state": state,
            "open": state == "진행 중"}


def create_proposal(owner, appointment_id, participants, public_reason, proposal_type, new_schedule,
                    deadline_hours, appt_label="", appt_datetime=""):
    check_owner(owner)
    if not isinstance(appointment_id, str) or not ID_RE.match(appointment_id):
        raise StoreError("약속 번호가 올바르지 않습니다.")
    if proposal_type not in ("cancel", "reschedule"):
        raise StoreError("제안 종류를 선택해 주세요.")
    if not participants or len(participants) < 2:
        raise StoreError("그룹 제안은 본인을 제외한 참가자가 2명 이상일 때 쓸 수 있습니다.")
    if len(participants) > 30:
        raise StoreError("참가자는 30명까지 등록할 수 있습니다.")
    try:
        hours = float(deadline_hours)
        if not 0.25 <= hours <= 24 * 14:
            raise ValueError
    except (TypeError, ValueError):
        raise StoreError("응답 기한은 15분~14일 사이로 정해 주세요.") from None
    reason = re.sub(r"\s+", " ", str(public_reason or "")).strip()[:200]
    if not reason:
        raise StoreError("참가자에게 보여 줄 공개용 사유를 적어 주세요.")
    pid = "g_" + _id(9)
    deadline = (datetime.now() + timedelta(hours=hours)).strftime("%Y-%m-%d %H:%M:%S")
    with _db() as con:
        people = _resolve_contacts(con, owner, participants)
        if len(people) < 2:
            raise StoreError("서로 다른 참가자가 2명 이상 필요합니다.")
        con.execute("INSERT INTO proposals (id, owner, appointment_id, appt_label, appt_datetime, public_reason, "
                    "proposal_type, new_schedule, deadline, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (pid, owner, appointment_id, str(appt_label)[:40], str(appt_datetime)[:20], reason,
                     proposal_type, str(new_schedule or "")[:60], deadline, _now()))
        for p in people:
            part_id = "u_" + _id(8)
            con.execute("INSERT INTO participants (id, proposal_id, contact_id, alias) VALUES (?,?,?,?)",
                        (part_id, pid, p["id"], p["alias"]))
            con.execute("INSERT INTO tokens VALUES (?,?,0,?)", (_id(18), part_id, _now()))
        prop = con.execute("SELECT * FROM proposals WHERE id=?", (pid,)).fetchone()
        return _proposal_out(con, prop)


def _own_proposal(con, owner, proposal_id):
    check_owner(owner)
    prop = con.execute("SELECT * FROM proposals WHERE id=? AND owner=?", (proposal_id, owner)).fetchone()
    if not prop:
        raise StoreError("그룹 제안을 찾을 수 없습니다.", 404)
    return prop


def proposal_status(owner, proposal_id):
    with _db() as con:
        return _proposal_out(con, _own_proposal(con, owner, proposal_id))


def list_proposals(owner):
    check_owner(owner)
    with _db() as con:
        rows = con.execute("SELECT * FROM proposals WHERE owner=? ORDER BY created_at DESC LIMIT 50", (owner,)).fetchall()
        return [_proposal_out(con, r) for r in rows]


def withdraw(owner, proposal_id):
    with _db() as con:
        prop = _own_proposal(con, owner, proposal_id)
        if prop["finalized"]:
            raise StoreError("이미 확정된 제안은 철회할 수 없습니다.")
        con.execute("UPDATE proposals SET withdrawn=1 WHERE id=?", (proposal_id,))
        con.execute("UPDATE tokens SET revoked=1 WHERE participant_id IN "
                    "(SELECT id FROM participants WHERE proposal_id=?)", (proposal_id,))
        return _proposal_out(con, con.execute("SELECT * FROM proposals WHERE id=?", (proposal_id,)).fetchone())


def reissue(owner, proposal_id, participant_id):
    """링크 재발급: 이전 링크는 무효(철회) 처리. 이미 한 응답은 유지된다."""
    with _db() as con:
        prop = _own_proposal(con, owner, proposal_id)
        _, _, state = _status(con, prop)
        if state != "진행 중":
            raise StoreError(f"'{state}' 상태에서는 링크를 다시 발급할 수 없습니다.")
        if not con.execute("SELECT 1 FROM participants WHERE id=? AND proposal_id=?",
                           (participant_id, proposal_id)).fetchone():
            raise StoreError("참가자를 찾을 수 없습니다.", 404)
        con.execute("UPDATE tokens SET revoked=1 WHERE participant_id=?", (participant_id,))
        con.execute("INSERT INTO tokens VALUES (?,?,0,?)", (_id(18), participant_id, _now()))
        return _proposal_out(con, prop)


def _by_token(con, token):
    if not isinstance(token, str) or not 10 <= len(token) <= 64:
        raise StoreError("링크가 올바르지 않습니다.", 404)
    row = con.execute(
        "SELECT t.revoked, p.id AS participant_id, p.alias, p.response, p.responded_at, p.proposal_id "
        "FROM tokens t JOIN participants p ON p.id=t.participant_id WHERE t.token=?", (token,)).fetchone()
    if not row:
        raise StoreError("존재하지 않는 링크입니다.", 404)
    prop = con.execute("SELECT * FROM proposals WHERE id=?", (row["proposal_id"],)).fetchone()
    return row, prop


def vote_view(token):
    with _db() as con:
        row, prop = _by_token(con, token)
        _, counts, state = _status(con, prop)
        link_state = "철회된 링크" if row["revoked"] else state
        return {
            "alias": row["alias"], "response": row["response"], "responded_at": row["responded_at"],
            "appt_label": prop["appt_label"], "appt_datetime": prop["appt_datetime"],
            "public_reason": prop["public_reason"], "proposal_type": prop["proposal_type"],
            "new_schedule": prop["new_schedule"], "deadline": prop["deadline"],
            "state": link_state, "can_respond": (not row["revoked"]) and state == "진행 중" and not row["response"],
            "counts": counts,
        }


def vote(token, choice):
    if choice not in ("agree", "disagree"):
        raise StoreError("동의 또는 반대를 선택해 주세요.")
    with _db() as con:
        row, prop = _by_token(con, token)
        if row["revoked"]:
            raise StoreError("철회되었거나 다시 발급된 링크라 응답할 수 없습니다.", 410)
        _, _, state = _status(con, prop)
        if state != "진행 중" and not row["response"]:
            raise StoreError(f"이 제안은 '{state}' 상태라 응답할 수 없습니다.", 410)
        # 참가자 한 명당 한 건: 아직 응답하지 않은 경우에만 기록된다.
        con.execute("UPDATE participants SET response=?, responded_at=? WHERE id=? AND response IS NULL",
                    (choice, _now(), row["participant_id"]))
    return vote_view(token)


def finalize(owner, proposal_id, kind, contacts):
    """동의 완료 → 전체 약속 취소 확정 / 합의 안 됨 → 본인 참석 취소. 영향받은 상대마다 1건씩 기록."""
    if kind not in ("group_cancel", "self_leave"):
        raise StoreError("확정 종류가 올바르지 않습니다.")
    with _db() as con:
        prop = _own_proposal(con, owner, proposal_id)
        _, _, state = _status(con, prop)
        if prop["finalized"] and prop["finalized"] != kind:
            raise StoreError("이미 다른 방식으로 확정된 제안입니다.")
        if kind == "group_cancel" and state != "동의 완료":
            raise StoreError("참가자 전원이 동의해야 전체 약속 취소를 확정할 수 있습니다.")
        if kind == "self_leave" and state == "동의 완료":
            raise StoreError("전원이 동의했으니 '전체 약속 취소 확정'을 사용하세요.")
        con.execute("UPDATE proposals SET finalized=? WHERE id=?", (kind, proposal_id))
        appointment_id, label, dt = prop["appointment_id"], prop["appt_label"], prop["appt_datetime"]
    return confirm_cancel(owner, appointment_id, contacts, kind, label, dt)
