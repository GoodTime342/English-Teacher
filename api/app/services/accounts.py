"""Removing an account with everything that belongs to it (an admin does this from the admin pages; services/admin.py says who may)."""
from sqlalchemy import delete, select, update

from ..models import Base, Message, Session, User, UserVocab, VocabWord


def picture_keys(db, user: User) -> list[str]:
    """The files in the image bucket that belong to the account: the profile picture, the pictures of the words it made, the pictures it chose."""
    keys = [user.avatar_key] if user.avatar_key else []
    keys += [k for k in db.scalars(select(VocabWord.image_key).where(VocabWord.user_id == user.id)) if k]
    keys += [k for k in db.scalars(select(UserVocab.my_image_key).where(UserVocab.user_id == user.id)) if k]
    return list(dict.fromkeys(keys))


def delete_user(db, user: User) -> list[str]:
    """Delete the account and every row that belongs to it: the rows of every table that points at the user are removed (or, where the table says
    SET NULL, kept without the user: notes sent from the feedback button), the conversations' messages first. Returns the picture files that
    were its own, for the caller to remove from the bucket once this is committed. The database does the same by itself on Postgres (ON
    DELETE CASCADE); doing it here as well keeps it true on any database and in the tests."""
    keys = picture_keys(db, user)
    db.execute(delete(Message).where(Message.session_id.in_(select(Session.id).where(Session.user_id == user.id))))
    for table in reversed(Base.metadata.sorted_tables):
        for fk in table.foreign_keys:
            if fk.column.table.name != "users" or table.name == "users":
                continue
            where = fk.parent == user.id
            db.execute(update(table).where(where).values({fk.parent.name: None}) if fk.ondelete == "SET NULL" else delete(table).where(where))
    db.execute(delete(User).where(User.id == user.id))
    db.commit()
    return keys
