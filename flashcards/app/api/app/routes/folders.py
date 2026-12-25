"""Folder CRUD for organizing decks (per-user, flat)."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import get_current_user_id
from ..db import connection
from ..repositories.folders import FolderRepository

from .dependencies import get_sqlite_path

router = APIRouter()

_MAX_FOLDER_NAME = 80


def _normalize_folder_name(name: str | None) -> str:
    text = (name or "").strip()
    if not text:
        raise ValueError("name required")
    if len(text) > _MAX_FOLDER_NAME:
        raise ValueError("name too long")
    return text


class FolderCreateReq(BaseModel):
    name: str = Field(..., max_length=_MAX_FOLDER_NAME)


class FolderPatchReq(BaseModel):
    name: str = Field(..., max_length=_MAX_FOLDER_NAME)


@router.get("/folders")
def list_folders(
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    with connection(sqlite_path) as conn:
        folders = FolderRepository(conn)
        return {"folders": folders.list_folders(user_id)}


@router.post("/folders")
def create_folder(
    req: FolderCreateReq,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    try:
        name = _normalize_folder_name(req.name)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    with connection(sqlite_path) as conn:
        folders = FolderRepository(conn)
        if folders.get_folder_by_name(name=name, owner_user_id=user_id):
            raise HTTPException(status_code=409, detail="folder name already exists")
        folder_id = folders.create_folder(name=name, owner_user_id=user_id)
        conn.commit()
        folder = folders.get_folder(folder_id)
        if not folder:
            raise HTTPException(status_code=500, detail="folder create failed")
        return folder


@router.patch("/folders/{folder_id}")
def patch_folder(
    folder_id: str,
    req: FolderPatchReq,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    if len(folder_id) > 80:
        raise HTTPException(status_code=400, detail="folder_id too long")
    try:
        name = _normalize_folder_name(req.name)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    with connection(sqlite_path) as conn:
        folders = FolderRepository(conn)
        folder = folders.get_folder(folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="folder not found")
        if not folders.is_owner(folder, user_id):
            raise HTTPException(status_code=403, detail="not folder owner")
        existing = folders.get_folder_by_name(name=name, owner_user_id=user_id)
        if existing and str(existing["id"]) != folder_id:
            raise HTTPException(status_code=409, detail="folder name already exists")
        updated = folders.rename_folder(folder_id, name=name)
        conn.commit()
        if not updated:
            raise HTTPException(status_code=404, detail="folder not found")
        return updated


@router.delete("/folders/{folder_id}")
def delete_folder(
    folder_id: str,
    user_id: str = Depends(get_current_user_id),
    sqlite_path: str = Depends(get_sqlite_path),
):
    """Delete folder; decks in it become uncategorized (folder_id cleared)."""
    if len(folder_id) > 80:
        raise HTTPException(status_code=400, detail="folder_id too long")

    with connection(sqlite_path) as conn:
        folders = FolderRepository(conn)
        folder = folders.get_folder(folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="folder not found")
        if not folders.is_owner(folder, user_id):
            raise HTTPException(status_code=403, detail="not folder owner")
        deleted = folders.delete_folder(folder_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="folder not found")
        conn.commit()
        return {"folder_id": folder_id, "deleted": True}
