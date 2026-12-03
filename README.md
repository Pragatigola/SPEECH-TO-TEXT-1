# Speech to Text (Hindi + English, real-time)

Node/Express + WebSocket backend, PostgreSQL, React (Vite) frontend.
Speech-to-text: Deepgram Nova-3 (`language=multi`) streamed through the backend, so the API key stays on the server.

## 1. Tech Stack
1.React.js + Vite
2.Node.js + Express.js
3.WebSockets
4.PostgreSQL + pgAdmin 4
5.Deepgram Nova-3

## 2. Setup
```bash
createdb speechdb        # or in psql: CREATE DATABASE speechdb;

cd backend
npm install

cd ../frontend
npm install
```

## 3. Run (two terminals)
```bash
# Terminal 1
cd backend 
npm start

# Terminal 2
cd frontend 
npm run dev
```
Open http://localhost:5173 in Chrome and allow the microphone.

The `transcriptions` table is created automatically on first start.

## 4. Deploy (Render, single service)
- Create a free Postgres (Neon or Render) and copy its connection string.
- New Web Service from your GitHub repo:
  - Build command: `npm run build`
  - Start command: `npm start`
  - Env vars: `DEEPGRAM_API_KEY`, `DATABASE_URL`, `DB_SSL=true`

## API
- `GET /api/transcriptions`
- `POST /api/transcriptions` `{ "text": "..." }`
- `PUT /api/transcriptions/:id` `{ "text": "..." }`
- `DELETE /api/transcriptions/:id`
- WebSocket `/ws/transcribe` (16 kHz mono PCM16 audio in, Deepgram JSON out)
