"""Catalog lookup and bounded, illustrative career guidance."""

import re
import unicodedata

CAREER = re.compile(r"ทำงาน|สายงาน|อาชีพ|\b(?:career|job|work as|become)\b", re.I)
SOFTWARE = (
    ("พัฒนาซอฟต์แวร์", "นักพัฒนาซอฟต์แวร์", "ซอฟแวร์", "ซอฟต์แวร์", "โปรแกรมเมอร์", "software developer",
     "software engineer", "programmer", "สายซอฟแวร์", "สายซอฟต์แวร์", "สายซอฟท์แวร์"),
    ("การสร้างซอฟต์แวร์", "การออกแบบและพัฒนาซอฟต์แวร์", "การทดสอบซอฟต์แวร์",
     "การพัฒนาซอฟต์แวร์", "การเขียนโปรแกรม", "วิศวกรรมซอฟต์แวร์", "ฐานข้อมูล",
     "software development", "software testing", "programming", "software engineering", "database"),
)
GAMES = (
    ("พัฒนาเกม", "ทำเกม", "สร้างเกม", "เขียนเกม", "ออกแบบเกม", "โปรแกรมเกม",
     "ผลิตเกม", "game development", "game developer", "game programming", "game design",
     "make games", "make a game", "build a game"),
    ("การโปรแกรมเกม", "การผลิตเกมดิจิทัล", "การออกแบบและพัฒนาเกม", "การพัฒนาเกม",
     "ออกแบบเกม", "เขียนโปรแกรมเกม", "game programming", "game production",
     "game design", "game development"),
)
WEB = (
    ("พัฒนาเว็บ", "ทำเว็บ", "เขียนเว็บ", "สร้างเว็บ", "web developer", "web development"),
    ("การโปรแกรมเว็บ", "การพัฒนาซอฟต์แวร์ประยุกต์บนเว็บ", "การพัฒนาเว็บ", "เทคโนโลยีเว็บ",
     "web programming", "web development", "web technology"),
)
APPS = (
    ("พัฒนาแอป", "เขียนแอป", "ทำแอป", "ทำแอพ", "สร้างแอป", "mobile developer"),
    ("โปรแกรมประยุกต์สำหรับอุปกรณ์เคลื่อนที่", "ซอฟต์แวร์บนอุปกรณ์เคลื่อนที่", "พัฒนาแอปพลิเคชัน",
     "mobile application", "mobile software"),
)
DEV_PATHS = (GAMES, WEB, APPS, SOFTWARE)
CAREER_PATHS = (
    (
        ("นักวิเคราะห์ข้อมูล", "data analyst", "data scientist", "นักวิทยาศาสตร์ข้อมูล"),
        ("การวิเคราะห์ข้อมูล", "สถิติ", "ฐานข้อมูล", "data analytics", "statistics", "database"),
    ),
    *DEV_PATHS,
    (
        ("นักการตลาด", "การตลาด", "marketing"),
        ("การตลาด", "พฤติกรรมผู้บริโภค", "marketing", "consumer behavior"),
    ),
)

GARDENING = (
    ("ทำสวน", "ปลูกพืช", "พืชสวน", "จัดสวน", "สวนพืช", "horticulture", "gardening"),
    ("พืชสวน", "ปลูกพืช", "จัดสวน", "horticulture", "gardening"),
)


def normalized_title(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    return "".join(c for c in value if not c.isspace() and unicodedata.category(c) != "Cf")


def career_path(message):
    text = re.sub(r"ซอฟ(?:ต์|ท์|ท|ต)?แวร์", "ซอฟต์แวร์", message.casefold())
    if re.search(r"ไม่(?:อยาก|เอา|สนใจ|ชอบ)\s*(?:ทำ|สร้าง|พัฒนา|เขียน)?(?:เกม|เว็บ|แอป|ซอฟต์แวร์)", text):
        return None
    if re.search(r"(?:ทำ|สร้าง|พัฒนา|ออกแบบ|เขียน(?:โปรแกรม)?)\s*เกม|\bgame (?:dev|design|programming)", text):
        return GAMES
    return next(
        (path for path in (*CAREER_PATHS, GARDENING) if any(term in text for term in path[0])), None
    )


def course_reference(message, catalog, *, embedded=False):
    query = message.strip().strip("“”\"'").strip()
    query = re.sub(r"^(?:ค้นหา|ขอดูวิชา|search for|find)\s*", "", query, flags=re.I)
    needle = normalized_title(query)
    if not needle:
        return None
    best = (0, "")
    for course in catalog.courses:
        if course["campus"] != "บางเขน":
            continue
        for value in (course["subject_code"], course["subject_name_th"], course["subject_name_en"]):
            key = normalized_title(value)
            if key and key == needle:
                return value
            if embedded and len(key) >= 8 and len(key) > best[0] and key in needle:
                best = (len(key), value)
    return best[1] or None


def career_fallback(language, rows, from_course, path=None):
    thai = language == "th"
    if not rows:
        return (
            "ช่วยระบุชื่ออาชีพ หรือชื่อ/รหัสวิชาที่อยากใช้เป็นจุดเริ่มต้นได้ไหมครับ?"
            if thai
            else "Which job title or course name/code would you like to start from?"
        )
    if not from_course:
        if path:
            suggestions = []
            field = "subject_name_th" if thai else "subject_name_en"
            separator = " — "
            seen = set()
            for row in rows:
                course = row["course"]
                title = course[field]
                if not title or title in seen:
                    continue
                skill = next((term for term in path[1] if term in title.casefold()), None)
                if skill:
                    seen.add(title)
                    suggestions.append(f"{course['subject_code']} {title}{separator}{skill}")
                if len(suggestions) == 2:
                    break
            if suggestions:
                intro = (
                    "วิชาที่น่าเริ่มและทักษะจากชื่อวิชา"
                    if thai
                    else "Starting courses and skills indicated by their titles"
                )
                return intro + "\n" + "\n".join(suggestions)
        return (
            "ลองเริ่มจากวิชาในการ์ด แล้วเทียบคำอธิบายรายวิชากับทักษะในประกาศงานที่สนใจครับ"
            if thai
            else "Start with the courses below and compare their descriptions with the skills listed in job postings."
        )
    course = rows[0]["course"]
    titles = course["subject_name_th"] + " " + course["subject_name_en"]
    for roles, skills in (*CAREER_PATHS, GARDENING):
        if any(skill.casefold() in titles.casefold() for skill in skills):
            role = roles[0] if thai else roles[-1]
            if roles == SOFTWARE[0]:
                role = "นักพัฒนาซอฟต์แวร์" if thai else "software developer"
            elif roles == WEB[0]:
                role = "นักพัฒนาเว็บ" if thai else "web developer"
            elif roles == APPS[0]:
                role = "นักพัฒนาแอป" if thai else "mobile developer"
            elif roles == GAMES[0]:
                role = "นักพัฒนาเกม" if thai else "game developer"
            return (
                f"เนื้อหาของ {course['subject_code']} เกี่ยวข้องกับทักษะที่นำไปต่อยอดในสาย {role} ได้ "
                "ลองเทียบคำอธิบายวิชากับประกาศงานเพื่อดูว่าต้องฝึกอะไรเพิ่มครับ"
                if thai
                else f"{course['subject_code']} may build skills relevant to {role}. "
                "Compare the course description with a job posting to identify additional skills."
            )
    return (
        "ยังระบุสายงานจากข้อมูลวิชานี้ได้ไม่ชัดครับ บอกทักษะหรือโปรเจกต์ที่ได้ทำในวิชาเพิ่มได้ไหมครับ?"
        if thai
        else "The catalog does not give enough detail to suggest a career confidently. What skills or projects did the course cover?"
    )


def rank_goal_courses(rows, path, interest):
    """Prefer matching titles and show one representative version per title."""
    def key(row):
        course = row["course"]
        th = course["subject_name_th"]
        title = (th + " " + course["subject_name_en"]).casefold()
        priority = next((i for i, term in enumerate(path[1]) if term in title), len(path[1]))
        if path is GAMES and interest == "ออกแบบเกม" and "ออกแบบ" in th:
            priority = -1
        version = course["subject_code"].split("-")[-1]
        return (priority, not bool(row["sections"]), -int(version) if version.isdigit() else 0)

    seen = set()
    distinct = []
    for row in sorted(rows, key=key):
        title = row["course"]["subject_name_th"] or row["course"]["subject_name_en"]
        if title not in seen:
            distinct.append(row)
        seen.add(title)
    direct = [row for row in distinct if any(term in (
        row["course"]["subject_name_th"] + " " + row["course"]["subject_name_en"]
    ).casefold() for term in path[1])]
    return direct or distinct


def goal_advice(rows, path, previous):
    """Tie the advice to courses actually in the response, including offline use."""
    first = rows[0]["course"]
    name = first["subject_name_th"] or first["subject_name_en"]
    if path is WEB or path is APPS:
        focus = "เว็บ" if path is WEB else "แอป"
        return f"ถ้าสนใจทำ{focus} ลองดูวิชา{name}ครับ แล้วลองเอาสิ่งที่เรียนไปทำโปรเจกต์เล็ก ๆ ของตัวเอง"
    if path is GAMES:
        if "โปรแกรมเกม" in name:
            text = f"ถ้าอยากเขียนโค้ดเกม ผมแนะนำ “{name}” ครับ"
            if "การจำลองทางฟิสิกส์" in (first.get("subject_desc_th") or ""):
                text += " จะได้เรียนเรื่องการจำลองฟิสิกส์ เช่น ทำยังไงให้ลูกบอลเด้งสมจริง"
        else:
            text = f"ถ้าอยากลองทำเกม วิชา{name}ตรงกับที่สนใจครับ"
        other = next((r["course"]["subject_name_th"] for r in rows[1:]
                      if "ผลิตเกม" in r["course"]["subject_name_th"]), None)
        if other:
            text += f" ถ้าชอบคิดเนื้อเรื่องกับออกแบบตัวละครมากกว่า ลองดู “{other}” ครับ"
        return text
    text = f"ถ้าอยากฝึกทักษะไว้ทำงานสายซอฟต์แวร์ ผมแนะนำ “{name}” ครับ"
    if "การโปรแกรมเชิงวัตถุ" in (first.get("subject_desc_th") or ""):
        text += " วิชานี้สอนการเขียนโปรแกรมเชิงวัตถุ ช่วยให้แบ่งโค้ดเป็นส่วน ๆ ได้เป็นระบบขึ้น"
    other = next((r["course"]["subject_name_th"] for r in rows[1:]
                  if "ทดสอบ" in r["course"]["subject_name_th"]), None)
    if other:
        text += f" ส่วน “{other}” จะช่วยให้รู้วิธีหาบั๊ก"
    if not previous:
        text += " อยากลองทำเว็บ แอป หรือเกมก่อนดีครับ?"
    return text
