"""Explain which verified search stage stopped the remaining candidate courses."""

# Each message describes the courses that reached this stage of the search.
REASONS = {
    "language": (
        "ยังไม่พบวิชาเมื่อเว้นวิชาภาษาครับ ลองเปลี่ยนหัวข้อ หรือพิมพ์ ‘รวมภาษาด้วย’ ถ้าสนใจวิชาภาษาด้วย",
        "No courses matched after excluding language courses. Try a different topic or ask to include language courses.",
    ),
    "ge": (
        "เจอรายวิชาที่เกี่ยวข้องในแค็ตตาล็อกบางเขน แต่ยังไม่พบวิชาที่ตรงเกณฑ์ GE หรือสมรรถนะที่เลือกในชุดข้อมูลนี้ครับ",
        "Related courses are in the Bangkhen catalog, but none match the selected GE or competency criteria in this snapshot.",
    ),
    "english": (
        "ยังไม่พบวิชาที่ตรงเงื่อนไขเมื่อเว้นวิชาภาษาอังกฤษครับ ลองปรับเงื่อนไขการค้นหาได้เลย",
        "No courses matched after excluding English courses. Try adjusting your search filters.",
    ),
    "faculty": (
        "เจอรายวิชาที่เกี่ยวข้อง แต่ไม่พบวิชาหรือหมู่เรียนที่ผ่านตัวกรองคณะครับ",
        "I found related courses, but no course or section matched the faculty filter.",
    ),
    "credits": (
        "เจอรายวิชาที่เกี่ยวข้อง แต่หน่วยกิตไม่ตรงช่วงที่เลือก หรือบางวิชายังไม่มีข้อมูลหน่วยกิตครับ",
        "I found related courses, but their credits are outside the selected range or missing from the snapshot.",
    ),
    "schedule": (
        "เจอรายวิชาที่เกี่ยวข้อง แต่ชุดข้อมูลนี้ยังไม่มีหมู่เรียนที่ระบุวันและเวลาครบสำหรับตรวจตารางครับ",
        "I found related courses, but the snapshot lacks complete section times to check them against your schedule.",
    ),
    "days": (
        "ยังไม่พบหมู่ที่ตรงวันครับ วิชาที่ผ่านเงื่อนไขก่อนหน้ามีหมู่เรียนในชุดข้อมูล แต่หมู่เหล่านั้นมีคาบอยู่นอกวันที่คุณเลือก",
        "No sections matched the selected days. The courses that passed the earlier filters have at least one class outside those days.",
    ),
    "times": (
        "ยังไม่พบหมู่ที่ตรงเวลาครับ เจอหมู่ในวันที่คุณเลือก แต่เวลาเรียนอยู่นอกช่วงที่กำหนด ลองขยายช่วงเวลาหรือพิมพ์ ‘กี่โมงก็ได้’",
        "I found sections on the selected days, but none fit the time window. Try widening the window or say ‘any time’.",
    ),
    "planning": (
        "เจอหมู่ที่ตรงวันเวลา แต่เพิ่มลงแผนไม่ได้ตามข้อมูลที่มีครับ ลองตรวจวิชาที่เลือกไว้หรือเงื่อนไขของหมู่เรียน",
        "I found sections that fit the requested days and times, but they could not be added under the current planning criteria.",
    ),
    "conflict": (
        "เจอหมู่ที่ตรงวันเวลาครับ แต่หมู่ที่เพิ่มลงแผนได้มีเวลาชนกับตารางของคุณ",
        "I found sections matching the requested days and times, but the otherwise plannable sections overlap your timetable.",
    ),
}


def summarize_blockers(counts, language):
    # The furthest stage reached has the most specific verified explanation.
    for reason in reversed(REASONS):
        if counts[reason]:
            return {
                "reason": reason,
                "course_count": counts[reason],
                "message": REASONS[reason][language == "en"],
            }
    return None


def section_blocker(local_sections, sections, day_sections, time_sections, fit, can_add, clashes):
    if not sections:
        return "faculty" if local_sections else "schedule"
    if not any(section["schedule_complete"] and section["time_slots"] for section in sections):
        return "schedule"
    if not day_sections:
        return "days"
    if not time_sections:
        return "times"
    if fit:
        return "conflict" if clashes and can_add else "planning"
    return None
