from pydantic import BaseModel


class Page[T](BaseModel):
    items: list[T]
    limit: int
    offset: int
    has_more: bool


class Error(BaseModel):
    code: str
    message: str


class Failure(BaseModel):
    error: Error
    request_id: str
