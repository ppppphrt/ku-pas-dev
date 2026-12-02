"""SKE international curriculum (B.E. 2565), transcribed from the supplied มคอ. 2."""

# Printed pages 24–28. The track-specific requirements are added below.
GROUPS = (
    ("1", "ศึกษาทั่วไป (GE)", 30),
    ("1.1", "อยู่ดีมีสุข", 7),
    ("1.2", "ศาสตร์แห่งผู้ประกอบการ", 3),
    ("1.3", "ภาษาและการสื่อสาร", 15),
    ("1.4", "พลเมืองไทยและพลเมืองโลก", 2),
    ("1.5", "สุนทรียศาสตร์", 3),
    ("2.1", "วิชาแกน", 10),
    ("2.2", "วิชาเฉพาะด้าน", 75),
    ("2.2.1", "ประเด็นด้านองค์การและระบบสารสนเทศ", 9),
    ("2.2.2", "เทคโนโลยีเพื่องานประยุกต์", 12),
    ("2.2.3", "เทคโนโลยีและวิธีการทางซอฟต์แวร์", 33),
    ("2.2.4", "โครงสร้างและพื้นฐานของระบบ", 6),
    ("2.2.5", "ฮาร์ดแวร์และสถาปัตยกรรมคอมพิวเตอร์", 4),
    ("2.2.6", "ทักษะและเทคนิควิศวกรรมซอฟต์แวร์และความรู้", 4),
    ("2.2.7", "พื้นฐานทางคณิตศาสตร์และวิทยาศาสตร์", 7),
    ("3", "วิชาเลือกเสรี", 6),
)

# Code: Thai title, English title, credits, curriculum group.
COURSES = {
    "01219114": ("การโปรแกรมคอมพิวเตอร์ I", "Computer Programming I", 3, "2.2.3"),
    "01219115": ("ปฏิบัติการการโปรแกรมคอมพิวเตอร์ I", "Computer Programming Laboratory I", 1, "2.2.3"),
    "01219116": ("การโปรแกรมคอมพิวเตอร์ II", "Computer Programming II", 3, "2.2.3"),
    "01219117": ("ปฏิบัติการการโปรแกรมคอมพิวเตอร์ II", "Computer Programming Laboratory II", 1, "2.2.3"),
    "01219118": ("คณิตศาสตร์เต็มหน่วยและพีชคณิตเชิงเส้น", "Discrete Mathematics and Linear Algebra", 4, "2.1"),
    "01219212": ("ปฏิบัติการโครงสร้างข้อมูลและขั้นตอนวิธี", "Data Structure and Algorithm Laboratory", 1, "2.2.3"),
    "01219217": ("โครงสร้างข้อมูลและขั้นตอนวิธี I", "Data Structure and Algorithm I", 3, "2.2.3"),
    "01219218": ("โครงสร้างข้อมูลและขั้นตอนวิธี II", "Data Structure and Algorithm II", 3, "2.2.3"),
    "01219222": ("พื้นฐานของระบบคอมพิวเตอร์", "Introduction to Computer Systems", 3, "2.2.5"),
    "01219223": ("ปฏิบัติการระบบคอมพิวเตอร์", "Computer System Laboratory", 1, "2.2.5"),
    "01219224": ("สถาปัตยกรรมเครือข่ายคอมพิวเตอร์และการโปรแกรม", "Computer Network Architecture and Programming", 3, "2.2.4"),
    "01219231": ("ระบบฐานข้อมูลสำหรับวิศวกรซอฟต์แวร์และความรู้", "Database Systems for Software and Knowledge Engineers", 3, "2.2.1"),
    "01219241": ("กระบวนการพัฒนาซอฟต์แวร์เชิงเดี่ยว", "Individual Software Development Process", 3, "2.2.3"),
    "01219243": ("หลักการออกแบบซอฟต์แวร์", "Principles of Software Design", 3, "2.2.3"),
    "01219313": ("ทักษะการสื่อสารสำหรับวิศวกรซอฟต์แวร์และความรู้", "Communication Skills for Software and Knowledge Engineers", 3, "2.2.6"),
    "01219325": ("ความมั่นคงปลอดภัยในการพัฒนาซอฟต์แวร์", "Software Development Security", 3, "2.2.4"),
    "01219335": ("การนำเข้าและรวบรวมข้อมูล", "Data Acquisition and Integration", 3, "2.2.1"),
    "01219343": ("การทดสอบซอฟต์แวร์", "Software Testing", 3, "2.2.3"),
    "01219346": ("กระบวนการพัฒนาซอฟต์แวร์เชิงกลุ่มและการจัดการโครงการ", "Collaborative Software Process and Project Management", 3, "2.2.3"),
    "01219366": ("วิศวกรรมความรู้", "Knowledge Engineering", 3, "2.2.2"),
    "01219367": ("การวิเคราะห์ข้อมูล", "Data Analytics", 3, "2.2.2"),
    "01219395": ("การเตรียมการโครงงานกลุ่มนวัตกรรมซอฟต์แวร์", "Innovative Software Group Project Preparation", 1, "2.3"),
    "01219399": ("การฝึกงาน", "Internship", 1, "4"),
    "01219449": ("แนวคิดหลักสำหรับสถาปัตยกรรมซอฟต์แวร์", "Principles of Software Architecture", 3, "2.2.3"),
    "01219461": ("วิศวกรรมข้อมูลขนาดใหญ่", "Big Data Engineering", 3, "2.2.1"),
    "01219462": ("วิศวกรรมซอฟต์แวร์สำหรับระบบที่เสริมด้วยปัญญาประดิษฐ์", "Software Engineering for AI-Enabled System", 3, "2.2.2"),
    "01219490": ("สหกิจศึกษา", "Cooperative Education", 9, "4"),
    "01219497": ("สัมมนาเชิงเทคนิคและปฏิบัติการทางวิศวกรรมซอฟต์แวร์และความรู้", "Hands-on Technical Seminar for Software and Knowledge Engineering", 1, "2.2.6"),
    "01219499": ("โครงงานกลุ่มนวัตกรรมซอฟต์แวร์", "Innovative Software Group Project", 3, "2.2.3"),
    "01204216": ("ความน่าจะเป็นและสถิติสำหรับวิศวกรคอมพิวเตอร์", "Probability and Statistics for Computer Engineers", 3, "2.1"),
    "01204461": ("ปัญญาประดิษฐ์", "Artificial Intelligence", 3, "2.2.2"),
    "01417167": ("คณิตศาสตร์วิศวกรรม I", "Engineering Mathematics I", 3, "2.1"),
    "01417168": ("คณิตศาสตร์วิศวกรรม II", "Engineering Mathematics II", 3, "2.2.7"),
    "01420111": ("ฟิสิกส์ทั่วไป I", "General Physics I", 3, "2.2.7"),
    "01420113": ("ปฏิบัติการฟิสิกส์ I", "Laboratory in Physics I", 1, "2.2.7"),
    "01999111": ("ศาสตร์แห่งแผ่นดิน", "Knowledge of the Land", 2, "1.4"),
}

# Unspecified course selections stay as credit slots, as printed on pages 34–41.
PE = ("กิจกรรมพลศึกษา (01175xxx)", "Physical Education Activities (01175xxx)", 1)
INFORMATION = ("วิชาสารสนเทศ/คอมพิวเตอร์", "Information or computer course", 3)
FOREIGN = ("ภาษาต่างประเทศ 1 ภาษา", "Foreign language", 3)
THAI = ("ภาษาไทย", "Thai language", 3)
ENTREPRENEUR = ("GE ศาสตร์แห่งผู้ประกอบการ", "GE · Entrepreneurship", 3)
WELLNESS = ("GE อยู่ดีมีสุข", "GE · Wellness", 3)
ARTS = ("GE สุนทรียศาสตร์", "GE · Aesthetics", 3)
FREE = ("วิชาเลือกเสรี", "Free electives")
ELECTIVE = ("วิชาเฉพาะเลือก", "Program electives")

COMMON = {
    (1, 1): ("01219114 01219115 01219118 01417167 01420111 01420113 01999111", (PE, INFORMATION)),
    (1, 2): ("01204216 01219116 01219117 01219217 01417168", (FOREIGN, ENTREPRENEUR)),
    (2, 1): ("01219212 01219218 01219224 01219231 01219241", (THAI, WELLNESS)),
}
YEAR2 = "01204461 01219222 01219223 01219243 01219335 01219343"
YEAR3 = "01219313 01219325 01219346 01219366 01219367"
TERMS = {
    "coop": {
        **COMMON,
        (2, 2): (YEAR2, (FOREIGN,)),
        (3, 1): (YEAR3, (WELLNESS,)),
        (3, 2): ("01219395 01219449 01219461 01219462", (ARTS, (*ELECTIVE, 6))),
        (4, 1): ("01219490", ()),
        (4, 2): ("01219497 01219499", (FOREIGN, (*ELECTIVE, 3), (*FREE, 6))),
    },
    "exchange": {
        **COMMON,
        (2, 2): (YEAR2, (FOREIGN, (*FREE, 3))),
        (3, 1): (YEAR3, (WELLNESS, (*FREE, 3))),
        (3, 2): ("01219449 01219461 01219462 01219497", ((*ELECTIVE, 3), FOREIGN, ARTS)),
        (4, 1): ("01219399", ((*ELECTIVE, 9),)),
        (4, 2): ("01219499", ((*ELECTIVE, 6),)),
    },
}

# Printed pages 42–59, 69 and 73. The primary path uses the SKE course
# when the PDF accepts an alternative from another curriculum.
PREREQUISITES = {
    "01219116": "01219114 01219115",
    "01219117": "01219114 01219115",
    "01219212": "01219114 01219115",
    "01219217": "01219118",
    "01219218": "01219217",
    "01219222": "01219114 01219115",
    "01219231": "01219217",
    "01219241": "01219116 01219117",
    "01219243": "01219116 01219117",
    "01219325": "01219241",
    "01219335": "01219114 01219115",
    "01219343": "01219241",
    "01219346": "01219241",
    "01219366": "01219118",
    "01219367": "01204216",
    "01219395": "01219241",
    "01219399": "01219241 01219243",
    "01219449": "01219241",
    "01219461": "01219217",
    "01219462": "01204216 01219241",
    "01219490": "01219241 01219243",
    "01219499": "01219395",
    "01204216": "01417167",
    "01204461": "01219217",
    "01417168": "01417167",
}
COREQUISITES = {
    "01219114": "01219115",
    "01219115": "01219114",
    "01219116": "01219117",
    "01219117": "01219116",
    "01219212": "01219217",
    "01219222": "01219223",
    "01219223": "01219222",
    "01420113": "01420111",
}
ALTERNATIVES = {
    "01219325": "01204341",
    "01219335": "01204113",
    "01219343": "01204341",
    "01219461": "01204212",
    "01204461": "01204313",
    "01420113": "01420117",
}


def demo_rows(period, track):
    coop = track == "coop"
    group_rows = (
        *GROUPS,
        ("2", "วิชาเฉพาะ", 95 if coop else 103),
        ("2.3", "วิชาเฉพาะเลือก", 10 if coop else 18),
        ("4", "ประสบการณ์ภาคสนาม", 9 if coop else 1),
    )
    groups = [
        dict(group_no=key, group_name=name, group_min_credits=credits, group_max_credits=credits)
        for key, name, credits in sorted(group_rows)
    ]
    placements = {}
    slots = []
    for (year, semester), (course_codes, elective_slots) in TERMS[track].items():
        placements.update((code, (year, semester)) for code in course_codes.split())
        slots.extend(
            dict(id=f"{year}-{semester}-{index}", class_year=year, semester=semester,
                 name=name, name_en=name_en, credits=credits)
            for index, (name, name_en, credits) in enumerate(elective_slots)
        )
    # The exchange timetable does not assign a term to this project prerequisite.
    if not coop:
        placements["01219395"] = (0, 0)
    subjects = [
        dict(subject_code=code, subject_name=COURSES[code][0], class_year=year, semester=semester,
             group_no=COURSES[code][3], demo_name_en=COURSES[code][1], demo_credits=COURSES[code][2],
             demo_catalog_code=f"{code}-65")
        for code, (year, semester) in placements.items()
    ]
    relations = [
        dict(subject_code=code, preco_code=requirement, preco_name=COURSES[requirement][0],
             preco_type=kind, demo_alternative=ALTERNATIVES.get(code) if index == 0 else None)
        for kind, rules in (("pre", PREREQUISITES), ("co", COREQUISITES))
        for code, requirements in rules.items() if code in placements
        for index, requirement in enumerate(requirements.split())
    ]
    year, semester = (
        (period.academic_year, period.semester - 1) if period.semester > 1
        else (period.academic_year - 1, 2)
    )
    grades = [
        dict(subject_code=code, grade=grade, academic_year=year, semester=semester)
        for code, grade in zip(COMMON[(1, 1)][0].split(), ("F", "B", "B+", "B+", "C+", "A", "A"), strict=True)
    ]
    if year < 2500:
        grades = []
    source = {
        "year": 2565,
        "track": track,
        "track_th": "แผนสหกิจศึกษา" if coop else "แผนสำหรับนิสิตแลกเปลี่ยนต่างประเทศ",
        "track_en": "Cooperative education" if coop else "International exchange",
        "pages": "24–37, 42–73" if coop else "24–33, 38–73",
        "focus": "01219114",
    }
    return groups, subjects, relations, grades, slots, source
