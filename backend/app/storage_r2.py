import os
import uuid
import boto3
from botocore.exceptions import ClientError

R2_PREFIX = "r2:"

def is_r2_configured() -> bool:
    return all(
        os.environ.get(k)
        for k in ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    )

def get_r2_client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ["R2_ENDPOINT"],
        aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )

def upload_attachment_to_r2(data: bytes, content_type: str, ext: str) -> str:
    bucket = os.environ["R2_BUCKET"]
    clean_ext = ext.lstrip(".").lower() or "bin"
    key = f"forum/attachments/{uuid.uuid4().hex}.{clean_ext}"
    get_r2_client().put_object(
        Bucket=bucket,
        Key=key,
        Body=data,
        ContentType=content_type or "application/octet-stream",
    )
    return f"{R2_PREFIX}{key}"

def get_attachment_object(stored_name: str):
    if not stored_name.startswith(R2_PREFIX):
        return None
    key = stored_name[len(R2_PREFIX):]
    bucket = os.environ["R2_BUCKET"]
    try:
        return get_r2_client().get_object(Bucket=bucket, Key=key)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        if code in ("NoSuchKey", "404"):
            return None
        raise

def delete_attachment_from_r2(stored_name: str) -> None:
    if not stored_name or not stored_name.startswith(R2_PREFIX):
        return
    key = stored_name[len(R2_PREFIX):]
    bucket = os.environ["R2_BUCKET"]
    try:
        get_r2_client().delete_object(Bucket=bucket, Key=key)
    except ClientError:
        pass