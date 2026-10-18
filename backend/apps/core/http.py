"""API 계층 공통 응답 형태: {"data", "meta"}."""
from rest_framework.response import Response

from apps.core.errors import DomainError


def ok(data=None, status=200):
    return Response({"data": data, "meta": {}}, status=status)


def created(resource_id):
    return ok({"id": str(resource_id)}, status=201)


def body(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


def version(data: dict, name: str) -> int:
    v = data.get(name)
    if not isinstance(v, int) or isinstance(v, bool):
        raise DomainError(f"{name}가 필요합니다.")
    return v


def mutation(r):
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


def query(request, name: str) -> str:
    value = request.query_params.get(name)
    if not value:
        raise DomainError(fields={name: "필수 조회 조건입니다."})
    return value
