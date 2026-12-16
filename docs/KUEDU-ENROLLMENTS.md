# ดึงรายวิชาที่นิสิตลงทะเบียนจาก KU-EDU

หน้า `/enrollments` เรียก backend ของ KU-PAS และแสดงรหัสวิชา ชื่อวิชา สถานะ ผู้สอน และเวลาเรียนจาก KU-EDU ใช้ได้ทั้ง local และ Vercel demo โดยไม่ต้องเปิดบัญชี SQLite บน Vercel มีลิงก์จากหน้าแรกและหน้าจัดตาราง

## ตั้งค่า server

ตั้ง environment variables ต่อไปนี้ใน Vercel Project Settings → Environment Variables แล้ว redeploy (local ให้ export ก่อนเปิด uvicorn; แอปไม่ได้อ่าน `.env` อัตโนมัติ):

- `KUEDU_USERNAME`: บัญชีบริการที่มีสิทธิ์เรียก KU-EDU
- `KUEDU_PASSWORD`: รหัสผ่านบัญชีบริการ
- `KUEDU_STUDENT_ACCESS`: JSON ของสิทธิ์นิสิตตามขั้นตอนด้านล่าง

ทุกค่าเป็น server-only ห้ามใช้ชื่อขึ้นต้น `VITE_` หรือ commit ค่าจริงลง Git ถ้าไม่มีค่าครบหรือรูปแบบสิทธิ์ผิด ระบบปิดการดึงข้อมูลไว้ แต่ค้น catalog และแชทยังใช้ได้ `/api/metadata` บอกสถานะ `enrollment_enabled` โดยไม่เปิดเผยรายชื่อนิสิต

## ออกรหัสเข้าถึงสำหรับกลุ่มทดลอง

หลังตรวจสอบตัวตนและสิทธิ์ของนิสิตแล้ว ให้ผู้ดูแลรันจาก root ของ repository:

```sh
python backend/issue_enrollment_access.py STUDENT_CODE --days 7
```

แทน `STUDENT_CODE` ด้วยรหัสนิสิต 10 หลัก คำสั่งสร้างรหัสสุ่ม 256 บิตและ JSON ตัวอย่างโครงสร้าง:

```json
{
  "<SHA-256 ของรหัสเข้าถึง 64 ตัวอักษร>": {
    "student_code": "<รหัสนิสิต 10 หลัก>",
    "expires_at": "2026-11-26T12:00:00+00:00"
  }
}
```

ส่ง **รหัสเข้าถึงต้นฉบับ** ให้นิสิตเจ้าของข้อมูลเป็นการส่วนตัว นำเฉพาะ JSON ที่มี hash ไปใส่ `KUEDU_STUDENT_ACCESS` รวม entries ไว้ใน object เดียวเมื่อต้องการเพิ่มหลายคน ห้ามเขียนทับ entries ของคนเดิมโดยไม่ตั้งใจ ค่าเริ่มต้นหมดอายุใน 7 วัน กำหนดได้ 1–30 วัน

ผู้ถือรหัสเข้าถึงสามารถอ่านข้อมูลของนิสิตที่ผูกไว้ได้จนหมดอายุ จึงต้องแจกเฉพาะเจ้าของข้อมูล รหัสนี้เป็นสิทธิ์ของกลุ่มทดลอง ไม่ใช่การยืนยันตัวตนผ่าน SSO หากต้องเพิกถอน ให้ลบ entry แล้ว redeploy; ถ้าต้องเปลี่ยนรหัส ให้ออกใหม่และลบ hash เดิมด้วย

## ใช้งาน

1. เปิด `/enrollments` หรือกด “รายวิชาที่ลงทะเบียน” ที่หน้าแรก
2. กรอกรหัสเข้าถึงที่ได้รับ เลือก **ปีการศึกษา พ.ศ.** เช่น `2568` และภาคเรียน `2` (ไม่มีการเดาปีหรือภาคปัจจุบัน)
3. กด “ดึงรายวิชาที่ลงทะเบียน” เพื่ออ่านผลลัพธ์
4. เลือกรายวิชาแล้วกด “นำวิชาที่เลือกไปจัดตาราง” เพื่อแสดงเวลาเรียนจาก API ใน `/timetable` โดยเลือกสถานะ A ไว้เริ่มต้น ให้ตรวจสอบสถานะอื่นก่อนเลือกเพิ่ม
5. ตารางที่นำเข้าเก็บใน sessionStorage ของเซสชันเบราว์เซอร์นี้ รีเฟรชแล้วยังอยู่ ไม่เก็บรหัสเข้าถึงหรือข้อมูลผู้สอน กดล้างตารางหรือล้างข้อมูลส่วนตัวเมื่อเสร็จ

API ภายใน (บน Vercel มี prefix `/api`):

```http
POST /api/enrollments/semester
Content-Type: application/json
X-Enrollment-Key: <รหัสเข้าถึงเฉพาะนิสิต>
```

```json
{"academic_year": 2568, "semester": 2}
```

backend หา `student_code` จากสิทธิ์ที่ตั้งไว้ รับเฉพาะปี พ.ศ. 2500–2700 และภาค 1–3 ไม่ยอมรับ `student_code` จากผู้เรียก จากนั้นขอ token ที่ `/kuedu/api/token/pair` และเรียก `/kuedu/api/std/enrollment/semester` ผ่าน HTTPS โดยตรง มี timeout, จำกัดขนาด response, ไม่ตาม redirect และไม่ส่ง credentials/token กลับ frontend เก็บเฉพาะ token ในหน่วยความจำ ต่ออายุผ่าน `/token/refresh` ก่อนหมดอายุหรือเมื่อได้รับ 401 และลองขอ token ใหม่หาก refresh ใช้ไม่ได้ บน serverless แต่ละ instance อาจต้องขอ token ใหม่เอง

ผลสำเร็จมี `academic_year`, `semester`, `source: KU-EDU` และ `courses` ซึ่งเก็บข้อมูลตามรูปแบบ upstream (รวม `instrs` และ `schedules`) ไม่ส่งรหัสนิสิตหรือ token กลับไป ผล `[]` แสดงว่าไม่มีรายการตามเงื่อนไข ไม่ถูกตีความเป็นข้อผิดพลาดของบริการ

Response สำหรับเส้นนี้ทั้งหมดตั้ง `Cache-Control: no-store` ไม่บันทึก request body/header หรือข้อมูลรายวิชาใน log ของแอป การตั้งค่า logging ภายนอก เช่น reverse proxy ต้องไม่บันทึก `X-Enrollment-Key` หรือ body เช่นกัน

## ขอบเขตข้อมูล

- แสดง `enroll_status` ตามต้นทาง เช่น `A`, `D` ทุกรายการยังแสดงอยู่ โดยเลือก A ไว้เริ่มต้นสำหรับนำเข้า และให้ผู้ใช้ตรวจเลือกสถานะอื่นเอง
- แปลง `schedules` เช่น `Th 16:30-19:30 ...` เป็นเวลาเรียนใน planner โดยตรง ไม่เลือก section ของ snapshot แทน และไม่เดาหน่วยกิตหรือเลขหมู่ ถ้าแปลงเวลาไม่ครบ จะแสดงข้อความเดิมและหยุดการค้นหา GE ตามเวลาว่างจนกว่าผู้ใช้จะตรวจหรือลบวิชานั้น
- ค้น GE โดยส่งเฉพาะช่วงเวลาและรหัสวิชาที่นำเข้าเป็นข้อจำกัดให้ backend แยกจาก catalog refs ไม่ส่งชื่อวิชา ผู้สอน ห้อง หรือรหัสเข้าถึงเข้า LLM/feedback
- ตรวจเวลาชนกับทั้งวิชาจาก KU-EDU และวิชาที่วางแผนไว้ก่อนนำเข้า/เพิ่มแผน ข้อมูล catalog อาจต่างจากภาคจริง และยังไม่ทราบหน่วยกิตรวมของวิชา KU-EDU การวางแผนไม่ใช่การเปลี่ยนการลงทะเบียนจริง
- รหัสเข้าถึงผิด/หมดอายุ: 403; ยังไม่ตั้งค่า: 503; upstream ผิดพลาด/รูปแบบผิด: 502; timeout: 504 ข้อผิดพลาดไม่เปิดเผยข้อมูลดิบของ upstream

## ตรวจหลัง deploy

- ตั้งค่า server ทั้งสามค่า ออกรหัสเฉพาะนิสิตผู้ทดสอบ แล้วตรวจ `enrollment_enabled: true`
- เปิด `/enrollments` โดยตรงและจากหน้าแรก ทดสอบปี พ.ศ./ภาคที่ยืนยันว่ามีข้อมูล
- ตรวจรหัสวิชา ผู้สอน เวลา และสถานะเทียบ Swagger ด้วยนิสิต/ภาคเดียวกัน
- เปลี่ยนปี/ภาคแล้วผลเดิมต้องหาย; ทดลองภาคที่ไม่มีข้อมูล และรหัสผิด/หมดอายุ
- ล้างข้อมูลระหว่างโหลดหรือออกจากหน้า แล้วต้องไม่แสดงผลลัพธ์ของคำขอก่อนหน้า
- ผู้ใช้ส่ง `student_code` เพิ่มใน body ต้องถูกปฏิเสธ และรหัสหนึ่งต้องไม่ดึงข้อมูลของนิสิตอีกคนได้

Automated tests ใช้ข้อมูลสังเคราะห์และ mock upstream ครอบคลุมการผูกสิทธิ์ ปี พ.ศ. การต่ออายุ token ข้อผิดพลาด และการล้างข้อมูลส่วนตัว ต้องทดสอบบน Vercel กับ credentials และสิทธิ์จริงอีกครั้งก่อนแจกกลุ่มทดลอง

เอกสาร API: https://webhost.oea.ku.ac.th/kuedu/api/docs

## Degree progress pilot

The degree plan at `/degree-plan` uses an explicitly scoped student access
code. Generate a code with `python backend/issue_enrollment_access.py STUDENT_CODE --degree-plan`
and add its hashed grant to `KUEDU_STUDENT_ACCESS` through the existing
secret-management workflow. Enrollment-only grants cannot read grades.
The KU-EDU account must be authorized for student status, grades, semester
enrollment, curriculum structure, plan subjects and prerequisites/corequisites.
Use `POST /degree-plan/demo` to exercise the interface with synthetic grades and
rules, without requesting KU-EDU student data.

The report uses grades before the selected term and credits from unambiguous
matches in the course catalog. Unmatched transfer credits, substitutions and
ambiguous course/group matches require review. The timetable assessment uses
the selected term's active KU-EDU registrations and optionally the KU-PAS
planned timetable. Catalog section times may be from another term. A previous
F on a prerequisite can be considered for a concurrent retake only with
[instructor approval under KU regulation 11.2](https://legal.psd.ku.ac.th/files/laws/J9RWvX_1711094289.pdf#page=5).
The report and its question history stay in memory while the page is open.
The degree plan chat uses local rules and has no external model integration.

The degree plan also displays each course's recommended curriculum terms and
the term associated with its reported grade. The F/W scenario in the plan and
private chat traces direct and indirect effects on uncompleted courses.
Assumptions apply to the open report in memory. Future offerings and approvals determine when affected courses can
actually be taken. The student workflow is inspired by
[KUEduPlan's visualization and scenario view](https://github.com/KUEduPlan/KUEduPlan-frontend/blob/main/src/pages/Visualization.tsx).

The public example in the degree plan uses the international Software and
Knowledge Engineering curriculum revised in B.E. 2565. Select the cooperative
or international-exchange track through `POST /degree-plan/demo?track=coop` or
`?track=exchange`. The curriculum PDF supplies the 140-credit structure,
recommended terms, course credits and requirements. Unspecified GE and elective
choices appear as credit slots. The fictional record uses the SKE prerequisite
path for options with an equivalent course. Equivalent codes appear in the
rule text. Section time data comes from the catalog snapshot.

## University student sessions

Request a KU ALL-Login web-app registration with the Office of Computer
Services. For Vercel register redirect URI
`https://ku-pas-dev.vercel.app/api/ku-student/callback`. Supply the following
through the Production server environment.

- `KU_ALL_LOGIN_AUTHORIZE_URL`, `KU_ALL_LOGIN_TOKEN_URL`, `KU_ALL_LOGIN_PROFILE_URL`,
  and `KU_ALL_LOGIN_REDIRECT_URI` are the registered HTTPS authorization,
  token, bearer profile and callback URLs.
- `KU_ALL_LOGIN_CLIENT_ID`, `KU_ALL_LOGIN_CLIENT_SECRET`, and optional
  `KU_ALL_LOGIN_SCOPE` are issued by the provider. Set
  `KU_ALL_LOGIN_TOKEN_AUTH=basic` if the provider's token endpoint uses Basic
  authorization. The default sends client credentials in the token form.
- `KU_ALL_LOGIN_STUDENT_FIELD` is the authoritative top-level student
  identity field from the bearer profile. Set
  `KU_ALL_LOGIN_STUDENT_FORMAT=nontri` for an account such as
  `b6600000001` or `student_code` for an authoritative numeric field.
- Set `KU_STUDENT_SESSION_SECRET` to a separate random secret of at least
  32 bytes. The callback uses PKCE and a signed short-lived transaction
  cookie. The student session uses a secure HttpOnly cookie.
- The KU-EDU service account must have institutional permission for student
  status, grades, enrollment by semester and curriculum endpoints. The
  server selects the real student from the verified KU ALL-Login session.
  Grade reports and university schedules use the selected term.

Use a same-origin HTTPS frontend and API. On the deployed site the
`/degree-plan` entry verifies the session, loads the chosen term, and shows
registered class times in the timetable for the session. Verify the
authorization exchange with the registered playground first, then compare an
authorized student's grade and registration records against KU-EDU on the
production domain.

[KU ALL-Login service and app registration](https://ocs.ku.ac.th/ku-all-login/)

### KU-PAS details for the OCS registration form

| Field | Application details |
| --- | --- |
| Application | KU-PAS, Kasetsart University Personalized Academic Scheduling System |
| Scope | Bangkhen student account sign-in for a private degree progress report and personal timetable |
| Website | `https://ku-pas-dev.vercel.app/` |
| Authorization callback | `https://ku-pas-dev.vercel.app/api/ku-student/callback` |
| Landing page after sign-out | `https://ku-pas-dev.vercel.app/degree-plan` |
| Client | Confidential web application using OAuth authorization code and PKCE S256 |
| Requested profile data | The authoritative student identity field needed for KU-EDU lookup |
| KU-EDU data | Student status, academic grades, semester enrollment, curriculum structure, planned courses and prerequisites |

The form asks for the sponsoring unit, technical contacts, IP address and
authorized signatures. The sponsoring unit can confirm those fields with
OCS, including the accepted IP configuration for Vercel.
[OCS registration form](https://ocs.ku.ac.th/new/news/2562/ku-all-login.pdf)

After OCS issues the client, test a successful sign-in and a cancelled
sign-in in the registered environment. With an authorized student account,
compare earned and remaining credits against KU-EDU and confirm that the
browser shows the enrolled timetable for the selected term. Verify that
sign-out clears the university timetable and that the report API returns
`401` after sign-out.

## ใช้ผลการเรียนในแชต

พิมพ์ “ถามแผนการเรียน” หรือ “ถ้าถอนคอมโปร 1 จะจบช้าไหม” เลือกปีและเทอมที่จะวิเคราะห์ ใช้บัญชี KU ที่เชื่อมแล้วหรือกรอกรหัสทดลองที่มีสิทธิ์ `degree_plan` ในช่องส่วนตัวเท่านั้น ห้ามพิมพ์รหัสในแชต หากดึงผลไม่ได้ ให้ตรวจสิทธิ์และเทอม ระบบจะไม่ใช้เกรดตัวอย่างแทนนิสิต

- `backend/kuedu_academic.py` รับตัวตนจากเส้นทางรายงานที่ตรวจสิทธิ์แล้ว ใช้ EnrollmentService ติดต่อ KUEDU ฝั่งเซิร์ฟเวอร์ ตรวจรหัสในสถานะนิสิตและโหลดผลการเรียน ทะเบียน โครงสร้าง แผนรายเทอม และเงื่อนไขวิชา
- นับผลก่อนเทอมที่เลือกและทะเบียนสถานะ A ในเทอมนั้น คำตอบเรื่องแผนใช้ข้อมูลในหน่วยความจำของหน้าแชต ล้างด้วย “เริ่มใหม่” หรือปุ่มล้างข้อมูล ระบบล้างอัตโนมัติหลังโหลด 15 นาที การล้างนี้ไม่ลบตารางที่ยืนยันบันทึกไว้
- เมื่อค้นหาทั่วไป เบราว์เซอร์ส่งรหัสวิชาที่เว้นไว้ รหัสที่ลงและเวลาเรียนไปกรองที่ backend ไม่ส่งรายงาน เกรด หรือประวัติคำถามที่จัดเป็นเรื่องส่วนตัวไปยังโมเดล การค้นหารหัสเจาะจงยังเปิดดูรายละเอียดได้
- ลองถามต่อ “แล้วคอม 2 ล่ะ” หรือ “ควรลงอะไรแทน” หากชื่อซ้ำให้เลือกหมายเลขหรือระบุรหัส รุ่นรายวิชาและชื่อเล่นที่รองรับขึ้นกับข้อมูลชื่อไทย อังกฤษ และกฎใน degreePlan.js
- ปีที่ประเมินใช้ปีเข้าเรียนและลำดับวิชาบังคับก่อน สมมติว่าเริ่มลงซ้ำเทอมปกติถัดไป ทุกตัวจำเป็น เปิดให้เรียนต่อกัน และผ่านครั้งเดียว ไม่รวมซัมเมอร์ ตรวจวิชาเทียบโอน การเปิดจริง เพดานหน่วยกิต และเงื่อนไขจบกับหลักสูตรอีกครั้ง
- พิมพ์ “เพิ่มวิชา” ตามด้วยชื่อหรือรหัสและหมู่ หรือ “จัดตารางก่อนลงทะเบียน” แล้วส่งรายชื่อคั่นด้วยจุลภาค เลือกตัวเลือกและพิมพ์ “ยืนยัน” หรือ “ยกเลิก” ลอง “ดูตาราง” “ลบวิชา” “หา GE เพิ่มจากตารางที่มี” หรือ “ดูวิชา GE ตามสมรรถนะ” แล้วพิมพ์เลข 1–8 ทุกการเปลี่ยนตารางมีผลในแอปเท่านั้น

## เชื่อมแผนส่วนตัวก่อนเริ่มแชตบน Vercel

หน้า /login แยกบัญชี KU, กลุ่มทดลอง, แผนสมมติ และผู้เยี่ยมชม หน้าเว็บแสดงช่องกลุ่มทดลองเมื่อ /api/metadata แจ้ง grade_access_enabled เป็นจริง ซึ่งตรวจเฉพาะบัญชีบริการที่ตั้งค่าไว้และการมีสิทธิ์ degree_plan ที่ยังไม่หมดอายุ การตรวจนี้ไม่ทดสอบรหัสผ่านกับ KU-EDU และไม่เปิดเผยเจ้าของสิทธิ์

ผู้ดูแลตรวจสอบเจ้าของข้อมูลก่อนออกรหัสด้วยตัวเลือก --degree-plan ข้างต้น รหัสนิสิตอย่างเดียวใช้เข้าไม่ได้ สำหรับกลุ่มทดลอง หน้าเว็บส่งรหัสนิสิตและเทอมใน POST /api/degree-plan/pilot พร้อมการยินยอมและ X-Enrollment-Key เซิร์ฟเวอร์จะใช้รหัสนิสิตจากสิทธิ์ที่ตรวจแล้วเท่านั้น บัญชี KU ใช้รหัสจาก session โดยตรง

รายงานสำหรับแชตอยู่ในหน่วยความจำ 15 นาที ใช้ต่อเมื่อสลับหน้าภายในเว็บเดียวกัน ล้างได้จากแชตหรือหน้าเข้าสู่ระบบ การรีโหลดต้องเชื่อมใหม่ รายงานสมมติติดป้ายแยกและต้องเลือกเองเสมอ

## ตรวจสิทธิ์อ่านผลการเรียนแยกจากรายงานหลักสูตร

กรณีเพิ่มกลุ่มทดสอบโดยไม่แก้ Secret เดิม ใช้ KUEDU_GRADE_PILOT เฉพาะ Production รูปแบบเดียวกับ KUEDU_STUDENT_ACCESS ใส่เฉพาะรายการที่ออกด้วย --degree-plan และกำหนดอายุสั้น ถ้าแฮชซ้ำ ระบบจะรักษาสิทธิ์เดิมเสมอ ห้ามบันทึกรหัสเข้าถึงต้นฉบับใน Vercel หรือ Git

POST /api/degree-plan/grade-check ตรวจรหัสผ่าน X-Enrollment-Key พร้อม student_code และ consent ใน JSON แบบเดียวกับหน้าเข้าสู่ระบบโดยไม่ต้องระบุเทอม ระบบจะตรวจสิทธิ์ก่อนเรียก KU-EDU ใช้คำขอนี้กับเจ้าของข้อมูลที่ยินยอมเท่านั้น ผลสำเร็จระบุเพียงว่ามีแถวข้อมูลและมีผลการเรียนที่ไม่ว่างหรือไม่ ไม่มีชื่อ รหัสนิสิต รายวิชาหรือเกรดในผลตอบกลับ หากได้ 403 จาก KU-PAS ให้ตรวจรหัสเข้าถึงและอายุสิทธิ์ก่อน ส่วน 502 หรือ 504 จะแยกขั้น service_login และ grades เพื่อวินิจฉัยปัญหาฝั่งบริการ
