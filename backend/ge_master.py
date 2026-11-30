"""Course identities from the GE source register, independent of section availability."""

import base64
import csv
import gzip
import io
import os
import re
from functools import cache
from pathlib import Path

from chat_guidance import normalized_title


@cache
def course_names():
    packed = os.getenv("KU_GE_MASTER_NAMES_GZIP_B64")
    if packed:
        data = gzip.decompress(base64.b64decode(packed, validate=True)).decode("utf-8")
        return _read_names(io.StringIO(data))
    path = Path(os.getenv("KU_GE_MASTER_NAMES", Path(__file__).parent / "data/ge_master_names.csv"))
    if not path.is_file():
        return {}
    with path.open(encoding="utf-8", newline="") as stream:
        return _read_names(stream)


def _read_names(stream):
    return {row["subject_code"]: (row["subject_name_th"], row["subject_name_en"])
            for row in csv.DictReader(stream)}


def exact_master_codes(message):
    query = re.sub(r"^(?:ค้นหา(?:วิชา)?|ขอดูวิชา|search for|find)\s*", "", message.strip(), flags=re.I)
    key = normalized_title(query.strip("“”\"' "))
    return [code for code, names in course_names().items()
            if any(key == normalized_title(name) for name in names)]
