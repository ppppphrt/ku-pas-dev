# Typhoon สำหรับ KU-PAS บนเซิร์ฟเวอร์

บริการนี้ใช้ไฟล์น้ำหนัก Typhoon 2.5 Qwen3 4B GGUF Q4_K_M ไฟล์เดียวกับเดโม โดยตรวจ SHA-256 ก่อนติดตั้ง อิมเมจ Linux ใช้ `llama.cpp` รุ่น `b13119` ส่วนเดโมบน macOS ใช้ `b13141` Caddy รับ HTTPS และส่งต่อเฉพาะเส้นทางแชตกับรายการโมเดล การเข้าถึงโมเดลใช้ Bearer key ฝั่งเซิร์ฟเวอร์

ใช้เครื่อง Linux ที่เปิดตลอด มี Docker Compose และตั้ง DNS ของ subdomain มาที่เครื่อง เปิด TCP 80 และ 443 เพื่อให้ Caddy ออกและต่ออายุใบรับรอง HTTPS เก็บข้อมูลใบรับรองไว้ใน volume ของ Compose [เอกสาร Caddy Automatic HTTPS](https://caddyserver.com/docs/automatic-https)

จากโฟลเดอร์นี้บนเซิร์ฟเวอร์ ให้เปลี่ยน `typhoon.example.org` เป็นชื่อจริงและสร้างไฟล์ `.env` ใหม่หนึ่งครั้ง

```sh
umask 077
printf 'TYPHOON_HOST=%s\nLLAMA_API_KEY=%s\n' typhoon.example.org "$(openssl rand -hex 32)" > .env
sh fetch-model.sh
docker compose up -d
```

ตรวจว่า `GET /v1/models` ผ่าน HTTPS ตอบรหัส `401` เมื่อไม่มี key และคืน model ID `typhoon-local` เมื่อใช้ key ของเครื่องนี้ จากนั้นส่ง `POST /v1/chat/completions` ด้วยข้อความทดสอบภาษาไทยก่อนต่อ KU-PAS

ตั้งค่าฝั่งเซิร์ฟเวอร์ใน Vercel Preview ก่อน redeploy

| ตัวแปร | ค่า |
| --- | --- |
| `LLM_BASE_URL` | `https://typhoon.example.org/v1` โดยใช้ชื่อจริง |
| `LLM_MODEL` | `typhoon-local` |
| `LLM_API_KEY` | ค่า `LLAMA_API_KEY` ของเซิร์ฟเวอร์ เก็บเป็น Secret |
| `LLM_RESPONSE_FORMAT` | `json_schema` |

ทดสอบที่ `/api/chat` ด้วยคำถามที่ต้องเรียบเรียงจากข้อมูลวิชา เช่น “อยากกล้าพูดนำเสนอต่อหน้าคนเยอะ ๆ ควรเรียนวิชาไหน” ผลที่ผ่านต้องมี `engine=llm-api`, `llm_failure=null` และ `answer_sources` ต้องตรงกับรหัสจากผลค้น ตรวจคำถามต่อเนื่องเรื่องวันเรียน รวมถึงคำถามเรื่องหน่วยกิตคงเหลือที่ต้องส่งไปหน้าแผนหลักสูตร วัดเวลาจาก Preview ทั้งคำขอเดี่ยวและคำขอพร้อมกัน ตัวเชื่อมจำกัดเวลาเรียกโมเดลแต่ละครั้งไว้ที่ 30 วินาที และรวมการเรียกทั้งหมดในหนึ่งข้อความไว้ที่ 48 วินาที เมื่อ Preview ผ่านแล้วจึงใช้ค่าเดียวกันกับ Production และทดสอบจากโดเมน KU-PAS หลัง redeploy [เอกสาร Vercel Environment Variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

[ไฟล์น้ำหนัก Typhoon และไลเซนส์ Apache-2.0](https://huggingface.co/typhoon-ai/typhoon2.5-qwen3-4b-gguf) · [llama.cpp MIT](https://github.com/ggml-org/llama.cpp/blob/b13119/LICENSE) · [Caddy Apache-2.0](https://github.com/caddyserver/caddy/blob/v2.11.8/LICENSE)
