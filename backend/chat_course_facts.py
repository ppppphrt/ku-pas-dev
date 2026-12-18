"""Recognize and answer specific questions using catalog facts."""

import re

from chat_guidance import course_reference, normalized_title
from course_classification import program_classification

COURSE_CODE = re.compile(r"(?<!\d)\d{8}(?:\s*[-–—]\s*\d{2})?(?!\d)")
FACT_QUESTIONS = {
    "category": re.compile(
        r"เป็น\s*GE|อันไหน\s*(?:เป็น\s*)?GE|วิชาภาค|วิชาเฉพาะ|วิชาศึกษาทั่วไป"
        r"|\b(?:is .*\b(?:GE|general education)|course category|program[- ]specific)\b",
        re.I,
    ),
    "prerequisite": re.compile(
        r"บังคับก่อน|ต้อง(?:เรียน|ผ่าน)วิชา(?:ไหน|ใด|อะไร)ก่อน|วิชาที่ต้องเรียนมาก่อน"
        r"|\b(?:prerequisites?|what (?:do|should) I (?:take|study) first)\b",
        re.I,
    ),
    "schedule": re.compile(
        r"(?:เรียน|สอน|เปิดสอน|มี)\s*(?:วันไหน|วันอะไร|เวลาไหน|กี่โมง)|เวลาเรียน|ตาราง(?:เรียน)?(?:ของ|วิชา)"
        r"|(?:วันไหน|วันอะไร)บ้าง|เรียนตอนไหน|เปิดวันไหน"
        r"|\b(?:class times?|when (?:is|are|does).*\b(?:class|course|it)|schedule for)\b",
        re.I,
    ),
    "registration": re.compile(
        r"ที่นั่ง|ลง(?:ทะเบียน)?ได้ไหม|(?:เปิด|มี)\s*(?:สอน|หมู่).*เทอมนี้"
        r"|เทอมนี้.*(?:เปิด|หมู่|ลงทะเบียน)|\b(?:seats?|offered this term|can I register)\b",
        re.I,
    ),
}
FOLLOWUP = re.compile(
    r"^(?:แล้ว\s*)?(?:วิชานี้\s*|ตัวนี้\s*|this course\s+)?"
    r"(?:เรียน(?:วันไหน|วันอะไร|กี่โมง|เวลาไหน)|(?:แล้ว\s*)?ต้อง(?:เรียน|ผ่าน)วิชาอะไร(?:มาก่อน|ก่อน)"
    r"|(?:มี)?วิชาบังคับก่อน(?:ไหม|มั้ย)?|เหลือ(?:กี่)?ที่นั่ง(?:เท่าไหร่|กี่ที่)?"
    r"|เหลือกี่ที่นั่ง|(?:มี)?ที่นั่งว่าง(?:ไหม|มั้ย|กี่ที่)?|เป็น\s*GE\s*(?:หรือเปล่า|ไหม|มั้ย)?"
    r"|(?:what are (?:the|its) )?prerequisites?|is (?:it|this) GE|how many seats(?: are left)?"
    r"|when is (?:it|the class))\s*(?:ครับ|ค่ะ|คะ)?[\s?.!]*$",
    re.I,
)
DAY_NAMES = {
    "Mon": ("จันทร์", "Monday"), "Tue": ("อังคาร", "Tuesday"),
    "Wed": ("พุธ", "Wednesday"), "Thu": ("พฤหัสบดี", "Thursday"),
    "Fri": ("ศุกร์", "Friday"), "Sat": ("เสาร์", "Saturday"),
    "Sun": ("อาทิตย์", "Sunday"),
}


def question_fields(message):
    return [name for name, query in FACT_QUESTIONS.items() if query.search(message)]


def fact_references(message, current_interest, catalog):
    """Return exact codes and any choices that need the user to select a version."""
    refs = list(dict.fromkeys(
        re.sub(r"\s+", "", match).replace("–", "-").replace("—", "-")
        for match in COURSE_CODE.findall(message)
    ))
    if not refs:
        title = course_reference(message, catalog, embedded=True)
        if title:
            needle = normalized_title(title)
            refs = [
                course["subject_code"] for course in catalog.courses
                if course["campus"] == "บางเขน" and any(
                    normalized_title(course[field]) == needle
                    for field in ("subject_name_th", "subject_name_en")
                )
            ]
            if len(refs) > 1:
                return [], refs
        elif FOLLOWUP.fullmatch(message.strip()) and COURSE_CODE.fullmatch(current_interest):
            refs = [current_interest]

    codes = []
    for ref in refs:
        if "-" in ref:
            codes.append(ref)
            continue
        versions = [
            code for code, course in catalog.by_code.items()
            if code.partition("-")[0] == ref and course["campus"] == "บางเขน"
        ]
        if len(versions) > 1:
            return [], versions
        codes.extend(versions or [ref])
    return codes, []


def class_times_intro(rows, language):
    """Summarize the sections actually attached to the visible course cards."""
    thai = language == "th"
    days = {
        slot["day"]
        for row in rows for item in row["sections"]
        if item["section"]["schedule_complete"]
        for slot in item["section"]["time_slots"]
    }
    if not days:
        return (
            "เจอวิชาที่เกี่ยวข้องครับ แต่ยังไม่มีหมู่ที่ระบุวันและเวลาเรียนครบ "
            "ลองใช้รหัสวิชาด้านล่างเช็กตารางเทอมนี้ใน MyKU ได้เลยครับ"
            if thai else "I found related courses, but no complete class times. Check MyKU with the course codes below."
        )
    labels = [name[0 if thai else 1] for day, name in DAY_NAMES.items() if day in days]
    return (
        "มีเรียนวัน" + " วัน".join(labels) + "ครับ ดูเวลาแยกตามหมู่ด้านล่างได้เลย "
        "อย่าลืมเช็กตารางเทอมนี้ใน MyKU อีกครั้งนะครับ"
        if thai else "Classes meet on " + ", ".join(labels) + ". See section times below and verify this term in MyKU."
    )


def format_facts(codes, rows, fields, language, master):
    thai = language == "th"
    by_code = {row["course"]["subject_code"]: row for row in rows}
    answers = []
    for code in codes[:8]:
        row = by_code.get(code)
        if row is None:
            if code in master:
                name = master[code][0 if thai else 1]
                answers.append(
                    f"{name} ({code}) อยู่ในทะเบียน GE ข้อมูลรายวิชาและหมู่เรียนบางเขนยังไม่ครบครับ"
                    if thai else f"{name} ({code}) is listed in the GE register. Bangkhen details are unavailable."
                )
            else:
                answers.append(
                    f"ไม่พบรหัส {code} ในแค็ตตาล็อกบางเขนครับ"
                    if thai else f"{code} was not found in the Bangkhen catalog."
                )
            continue
        course = row["course"]
        name = course["subject_name_th" if thai else "subject_name_en"] or course["subject_name_th"]
        lines = [f"{name} ({code})"]
        if "category" in fields:
            labels = []
            if row["classification"]["status"] == "verified":
                labels.append("GE · วิชาศึกษาทั่วไป" if thai else "Verified general education (GE)")
            program = program_classification(code)
            if program:
                required = program["category"] == "required"
                label = (
                    "วิชาเฉพาะบังคับ" if required else "วิชาเฉพาะเลือก"
                ) if thai else ("Required program course" if required else "Program elective")
                labels.append(f"{label} · {program['program']} {program['academic_year']}")
            lines.append(" / ".join(labels) if labels else (
                "ข้อมูลที่มีอยู่ยังยืนยันหมวดวิชาไม่ได้ครับ"
                if thai else "The available sources do not confirm the course category."
            ))
        if "prerequisite" in fields:
            prerequisite = course["prerequisites"]
            lines.append(
                ("วิชาที่ต้องเรียนมาก่อน: " if thai else "Prerequisites: ") + prerequisite
                if prerequisite else (
                    "ชุดข้อมูลยังไม่ระบุว่าต้องเรียนวิชาใดมาก่อน ตรวจเงื่อนไขใน MyKU หรือเอกสารหลักสูตรได้ครับ"
                    if thai else "Prerequisite information is unavailable. Check MyKU or the curriculum."
                )
            )
        if "registration" in fields:
            lines.append(
                "ยังยืนยันการเปิดหมู่ ที่นั่งว่าง หรือสิทธิ์ลงทะเบียนของเทอมนี้ไม่ได้ครับ ตรวจข้อมูลล่าสุดใน MyKU ได้เลย"
                if thai else "Current sections, available seats and registration eligibility must be confirmed in MyKU."
            )
        if "schedule" in fields:
            sections = [
                item["section"] for item in row["sections"]
                if item["section"]["schedule_complete"] and item["section"]["time_slots"]
            ]
            if sections:
                lines.append(
                    "เวลาเรียนตามชุดข้อมูลที่ยังไม่ระบุเทอม" if thai else "Class times in the undated snapshot"
                )
                for section in sections[:4]:
                    times = ", ".join(
                        f"{DAY_NAMES[slot['day']][0 if thai else 1]} {slot['start']}–{slot['end']}"
                        for slot in section["time_slots"]
                    )
                    label = "หมู่" if thai else "Section"
                    lines.append(f"• {label} {section['section_code']} · {times}")
                if len(sections) > 4:
                    lines.append(
                        "ดูหมู่อื่นได้ในหน้ารายละเอียดวิชา" if thai else "Open the course details for more sections."
                    )
            else:
                lines.append(
                    "ชุดข้อมูลนี้ยังไม่มีหมู่ที่ระบุวันและเวลาเรียนครบครับ"
                    if thai else "The snapshot has no sections with a complete schedule."
                )
        answers.append("\n".join(lines))
    return "\n\n".join(answers)
