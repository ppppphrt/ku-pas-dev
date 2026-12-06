"""Resolve references to the ordered course cards previously shown in chat."""

import re
import unicodedata

ORDINALS = {
    "แรก": 1, "หนึ่ง": 1, "สอง": 2, "สาม": 3, "สี่": 4, "ห้า": 5,
    "หก": 6, "เจ็ด": 7, "แปด": 8, "สุดท้าย": -1,
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5,
    "sixth": 6, "seventh": 7, "eighth": 8, "last": -1,
}
THAI_ORDER = "สุดท้าย|แรก|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด"
ENGLISH_ORDER = "first|second|third|fourth|fifth|sixth|seventh|eighth|last"
ORDINAL = re.compile(
    rf"(?:รายวิชา|วิชา|ตัว|อัน|รายการ)(?:ลำดับ)?\s*(?:ที่\s*)?(?P<th>{THAI_ORDER}|\d+)"
    r"(?!\d|\s*(?:(?:[-–—]|ถึง|to)\s*\d+\s*)?(?:หน่วยกิต|credits?\b))"
    rf"|\b(?:the\s+)?(?P<en>{ENGLISH_ORDER}|\d+(?:st|nd|rd|th))\s+(?:one|course|result)\b"
    r"|\b(?:course|result|option)\s*#?\s*(?P<number>\d{1,2})\b"
    r"(?!\s*(?:(?:[-–—]|to)\s*\d+\s*)?credits?\b)",
    re.I,
)


def displayed_positions(message):
    """Positions are one-based, with -1 denoting the last displayed card."""
    text = unicodedata.normalize("NFKC", message).translate(
        str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
    )
    positions = []
    for match in ORDINAL.finditer(text):
        token = (match["th"] or match["en"] or match["number"]).casefold()
        if token[0].isdecimal():
            digits = re.sub(r"(?:st|nd|rd|th)$", "", token)
            # A catalog code is a direct lookup rather than a card position.
            if len(digits) >= 8:
                continue
            positions.append(int(digits))
        else:
            positions.append(ORDINALS[token])
    return list(dict.fromkeys(positions))


def referenced_codes(positions, previous_codes, by_code):
    """Preserve card order. An invalid position invalidates the whole request."""
    result = []
    for position in positions:
        index = position - 1 if position > 0 else len(previous_codes) - 1
        if position == 0 or not 0 <= index < len(previous_codes):
            return []
        code = previous_codes[index]
        if code not in by_code or by_code[code]["campus"] != "บางเขน":
            return []
        result.append(code)
    return list(dict.fromkeys(result))
