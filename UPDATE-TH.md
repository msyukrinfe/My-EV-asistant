# My EV Assistant v1.1 — อัปเดต EVO Live Voice

ไฟล์นี้เป็นซอร์สโค้ดเวอร์ชันปรับปรุงจาก ZIP ของเดิม ไม่ได้สร้าง Firebase Project ใหม่หรือเปลี่ยนฐานข้อมูลเดิม ไม่ได้ Deploy ไปยังบัญชีของผู้ใช้

## สิ่งที่ปรับปรุง
- แก้การอ่าน HTTP response ซึ่งเดิมเรียก JSON โดยไม่ตรวจชนิดข้อมูล กรณี proxy/server ส่งข้อความหรือหน้า HTML จะเห็น HTTP status และรหัสปัญหาที่เหมาะสม แทน Unexpected token
- ปรับพารามิเตอร์สร้าง Live Interaction ให้สอดคล้องกับตัวอย่าง Google Live Interactions API ใช้ ephemeral token และ WebRTC ในเบราว์เซอร์ ไม่ส่ง API key ถาวรให้ client
- ไม่ retry transport อัตโนมัติเมื่อ WebRTC ผิดพลาด ยังคงโหมดแชท/STT และอ่านออกเสียงเดิมไว้
- ป้องกันการเริ่ม session ซ้ำ ปิดไมโครโฟนเมื่อออกหรือสิ้นสุด session และพยายามปิด interaction ฝั่งเซิร์ฟเวอร์
- บังคับให้การควบคุม Live quota บน Vercel/production ใช้ Firestore Admin; เมื่อไม่พร้อมจะไม่เริ่ม Live session นับจำนวนครั้งที่พยายามสร้าง session ด้วย
- API ตอบด้วย JSON และ Cache-Control: no-store ในกรณีที่ควบคุมได้
- แก้เวอร์ชัน esbuild ให้ติดตั้งร่วมกับ Vite และเพิ่ม package-lock.json, ตั้ง Vercel ใช้ npm ci

## วิธีทำต่อจาก Google AI Studio (ไม่ต้องใช้โควตาสร้างโค้ด)
1. สำรองซอร์สเดิม แตก ZIP นี้ไปยังโฟลเดอร์ใหม่ รักษาไฟล์และโฟลเดอร์ทั้งหมด รวมถึง .env.example, .gitignore, package-lock.json
2. นำซอร์สโค้ดขึ้น GitHub (แนะนำ private repository) โดยไม่อัปโหลด .env, service account JSON, node_modules หรือ API key จริง
3. ใน Vercel เลือก Import Git Repository (หรือใช้ repo เดิมที่เชื่อมอยู่แล้ว) เลือก Hobby สำหรับโปรเจกต์ส่วนตัว, Node.js 24.x หรือ 22.x ที่รองรับแพ็กเกจ, Framework Vite, Build Command npm run build, Output Directory dist
4. ตั้ง Project Settings > Environment Variables ตาม .env.example โดยคัดลอกค่าจากระบบเดิมด้วยตนเอง ห้ามส่งค่าลับในแชทหรือ commit ขึ้น GitHub
   - GEMINI_API_KEY, GEMINI_MODEL, GEMINI_LIVE_MODEL (ค่าเดิม gemini-live-duplex-1 หากบัญชีรองรับ)
   - OWNER_EMAIL หรือ OWNER_UID (หากกำหนดทั้งคู่ ใช้ค่าที่ตรงกับบัญชี)
   - FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, FIREBASE_DATABASE_ID
   - VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_DATABASE_ID
   - งบโควตาแนะนำเริ่มต้น: MAX_AI_REQUESTS_PER_DAY=15, MAX_AI_REQUESTS_PER_MINUTE=3, MAX_LIVE_SESSIONS_PER_DAY=5, MAX_LIVE_SESSION_SECONDS=300
5. Deploy แล้วเพิ่มชื่อโดเมน Vercel ใน Firebase Authentication > Settings > Authorized domains จากนั้นเข้าสู่ระบบด้วยบัญชีเจ้าของ
6. เปิด /api/health ตรวจว่ามีการตั้งค่าคีย์และ Owner รวมถึง Firebase Admin (health เป็นการตรวจค่าที่กำหนด ไม่ใช่การยืนยันการเชื่อมต่อบริการภายนอกจริง)
7. ทดสอบแชทข้อความก่อน แล้วจึงเปิด EVO Live Voice และอนุญาตไมโครโฟน ขณะจอดรถในที่ปลอดภัย หากเกิดปัญหาให้จด HTTP status และ error code; ตรวจ runtime logs ใน Vercel โดยไม่ส่ง API key หรือ token

## การทดสอบในเครื่อง
ใช้ Node.js 24.x หรือ 22.x ที่รองรับ dependencies
```sh
npm ci
npm run lint
npm test
npm run build
npm start
```
การทดสอบท้องถิ่นต้องตั้งค่าไฟล์ .env ด้วยตนเอง (สร้างจาก .env.example) หากทดสอบใช้งานกับบัญชีจริง มิฉะนั้นระบบจะปฏิเสธคำขอที่ไม่มีสิทธิ์ สำหรับโปรแกรม local production ให้ตั้ง NODE_ENV=production แล้วใช้ npm start หลัง build ส่วน npm run dev เป็นการพัฒนาแบบ Vite middleware

## ข้อจำกัดที่ต้องทราบ
- การวิเคราะห์พบจุดที่ทำให้แอปแปลง non-JSON ไม่ได้ แต่ยังไม่ยืนยันสาเหตุ upstream ที่ตอบ A server error จริง ต้องทดสอบกับบัญชีผู้ใช้
- ยังไม่ได้ทดสอบ Gemini/Firebase ที่ใช้ credentials จริง, microphone, การสนทนาภาษาไทยหรือการ Deploy บน Vercel จริง คุณภาพและความพร้อมของโมเดลขึ้นกับบัญชีและบริการ
- โควตาของ Google AI Studio สำหรับสร้างแอปกับ Gemini API สำหรับใช้งานจริงเป็นคนละส่วน ถ้าโควตา API เต็ม การย้ายที่เขียนโค้ดหรือโฮสต์ไม่เพิ่มโควตา API ห้ามเปิด Billing เพื่อหลบข้อจำกัด หากต้องการใช้งานแบบไม่เสียเงิน ให้ตรวจสอบว่าโมเดลอนุญาต Free Tier และใช้ Firebase Spark, Vercel Hobby ต่อไป
- ตั้งค่าจำกัดเวลาที่ client และล็อกโควตาที่ server; ephemeral token หมดอายุไม่ได้รับประกันว่าจะปิดการเชื่อมต่อที่ยังเปิดอยู่หากอุปกรณ์ขาดการเชื่อมต่อ จึงไม่ได้รับประกันเพดานค่าใช้จ่ายจากโค้ดเพียงอย่างเดียว
- ใน ZIP เดิมไม่มี public/evo.png จึงยังใช้ภาพสำรองเดิมและไม่ได้แก้ธีม/เปลี่ยนภาพของแอป ไอคอนเดิมยังอยู่
- อย่าใช้ EVO แทนคู่มือรถหรือช่างสำหรับเหตุฉุกเฉิน ไม่โต้ตอบโดยใช้หน้าจอระหว่างขับขี่
