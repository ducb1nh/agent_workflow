# RULES.md: AI PHẢI ĐỌC TRƯỚC KHI VIẾT CODE

> File này là hợp đồng giữa người dùng và AI. Có thể đổi tên thành `AGENTS.md` hoặc `CLAUDE.md`
> nếu công cụ AI yêu cầu. Khi quy tắc ở đây mâu thuẫn với yêu cầu trong chat: **dừng lại và hỏi**.

---

## 0. Quy trình bắt buộc (đọc kỹ nhất)

1. **Không viết code ngay.** Trước hết trả lời ngắn: (a) file nào tạo/sửa và vì sao, (b) luồng dữ liệu thay đổi thế nào, (c) rủi ro, (d) cách tôi kiểm chứng.
2. **Chờ tôi duyệt kế hoạch** rồi mới viết.
3. Mỗi lần chỉ làm **1-3 file**, đúng một "lát cắt" nhỏ. Không làm việc ngoài phạm vi.
4. Viết xong: tóm tắt đã sửa gì, ở đâu, lệnh để chạy test và cách kiểm tra bằng tay.
5. Không chắc điều gì thì **nói rõ là không chắc**, đừng đoán.
6. Không tự ý: refactor, đổi tên, cài thư viện, thêm tính năng, sửa schema DB.

---

## 1. Dự án

**AI Agent Workflow Platform:** web cho người dùng tạo AI Agent (vai trò, system prompt, model), ghép thành Workflow **tuyến tính** (A → B → C), chạy **bất đồng bộ** và theo dõi từng bước (đầu vào, đầu ra, token, thời gian, lỗi).

**Làm trong MVP:** đăng ký/đăng nhập (JWT) · CRUD Agent · CRUD Workflow + sắp thứ tự bước · validate · chạy bất đồng bộ (202 + polling) · lịch sử run + chi tiết từng bước · timeout/retry/giới hạn chi phí.

**KHÔNG làm (trừ khi tôi yêu cầu rõ):** đồ thị kéo-thả, rẽ nhánh, vòng lặp, chạy song song, Redis/BullMQ, SSE/WebSocket, hủy run, admin/tổ chức, bộ nhớ dài hạn, chạy code do AI sinh ra, nhiều nhà cung cấp LLM.

---

## 2. Stack cố định

| Phần | Dùng | Ghi chú |
|---|---|---|
| Ngôn ngữ | TypeScript `strict` | Không dùng `any` |
| Frontend | Vite + React + Tailwind + shadcn/ui | |
| Backend | Node.js + Express | |
| Database | **PostgreSQL (Neon)** + Prisma | `provider = "postgresql"`, SSL (`?sslmode=require`) |
| Validation | Zod | Schema là nguồn sự thật duy nhất |
| Xác thực | JWT + bcrypt (hoặc argon2) | Không tự viết thuật toán mã hóa |
| LLM | SDK chính thức, bọc sau interface `LlmClient` | |
| Test | Vitest + Supertest | Test dùng `MockLlmClient` |
| Vận hành | Docker Compose + Git | `docker compose up` là chạy |

Cần thư viện mới ngoài bảng này: **hỏi trước**, nêu lý do và phương án không cần thư viện.

---

## 3. Cấu trúc thư mục

```
ai-agent-platform/
├── frontend/src/
│   ├── pages/          # Dashboard, Agents, AgentForm, Workflows, WorkflowBuilder, Runs, RunDetail, Login, Register
│   ├── components/     # UI dùng lại (shadcn/ui bọc lại nếu cần)
│   ├── hooks/          # useRunPolling, useAuth...
│   └── lib/            # apiClient.ts (duy nhất), kiểu dữ liệu từ Zod
├── backend/
│   ├── prisma/         # schema.prisma, migrations/
│   ├── tests/          # Vitest + Supertest
│   └── src/
│       ├── routes/     # chỉ nhận/trả HTTP
│       ├── services/   # logic nghiệp vụ, gọi Prisma
│       ├── executor/   # lõi chạy workflow (hàm thuần)
│       ├── llm/        # LlmClient, RealLlmClient, MockLlmClient
│       ├── schemas/    # Zod: hợp đồng dữ liệu
│       ├── middleware/ # auth, error handler, rate limit
│       ├── config/     # env.ts (Zod), limits.ts, models.ts
│       └── lib/        # AppError, logger
├── docs/               # decisions.md, learning-log.md, API.md, ERD
├── docker-compose.yml  # backend + frontend (kết nối Neon Postgres)
├── .env.example        # KHÔNG có giá trị thật
└── RULES.md
```

Một file một trách nhiệm. File > 200 dòng hoặc hàm > 40 dòng: đề xuất tách.

---

## 4. Kiến trúc (không được phá vỡ)

**Chiều phụ thuộc chỉ đi một hướng:** `routes → services → Prisma` · `services → executor → LlmClient`.

- `routes/` **không** chứa logic nghiệp vụ, **không** gọi Prisma trực tiếp. Chỉ: parse (Zod) → gọi service → trả `{ data }`.
- `services/` chứa nghiệp vụ và mọi truy vấn Prisma. **Mọi truy vấn dữ liệu người dùng đều lọc theo `userId`.**
- `executor/` là **hàm thuần TypeScript**: KHÔNG import Express, KHÔNG import Prisma, KHÔNG gọi SDK nhà cung cấp. Nhận `LlmClient` và hàm lưu trạng thái qua tham số (dependency injection).
- Nhà cung cấp LLM chỉ được nằm trong `llm/RealLlmClient.ts`.
- Mọi giá trị cấu hình (timeout, giới hạn, model cho phép) nằm trong `config/`, **không** hard-code số trong logic.
- Đọc biến môi trường **chỉ** qua `config/env.ts` (đã kiểm bằng Zod). Không dùng `process.env` rải rác.

```ts
// routes/agents.ts: ĐÚNG: mỏng
router.post("/", auth, async (req, res, next) => {
  try {
    const input = createAgentSchema.parse(req.body);
    const agent = await agentService.create(req.user.id, input);
    res.status(201).json({ data: agent });
  } catch (e) { next(e); }
});
```

---

## 5. Tiêu chuẩn code

- `strict: true`, không `any`, không `// @ts-ignore`. Kiểu lấy từ `z.infer`, **không viết tay hai bản**.
- Tên rõ nghĩa: file `camelCase.ts` (component `PascalCase.tsx`), biến/hàm `camelCase`, type/class `PascalCase`, hằng `UPPER_SNAKE`.
- Hàm nhỏ, một việc. Ưu tiên hàm thuần, ít trạng thái chung.
- Lỗi nghiệp vụ ném `AppError(code, message, httpStatus)`; **một** error handler trung tâm chuyển thành `{ error: { code, message } }`. Không `catch` rồi nuốt lỗi.
- Không `console.log`; dùng `logger`, luôn kèm `runId`/`agentRunId` khi liên quan tới run.
- Comment giải thích **vì sao**, không lặp lại **cái gì**. Không để code chết hoặc code bị comment.
- Không lặp logic 3 lần trở lên: rút thành hàm (nhưng đừng trừu tượng hóa sớm).

---

## 6. Database (PostgreSQL + Prisma)

**Bảng:** `users`, `agents`, `workflows`, `workflow_steps`, `workflow_runs`, `agent_runs` (xem cột trong `docs/API.md` và ERD).

Quy ước và lưu ý với PostgreSQL (Neon):

- Tên bảng/cột `snake_case` trong DB; model Prisma `PascalCase` dùng `@@map` / `@map`.
- Văn bản dài dùng `@db.Text` (`system_prompt`, `input_text`, `rendered_input`, `output`, `final_output`, `error_message`).
- Kiểu JSON dùng `Json` (cột `snapshot` — Prisma ánh xạ sang `JSONB` trên PostgreSQL).
- Encoding mặc định UTF-8 (hỗ trợ đầy đủ tiếng Việt, emoji). Kết nối Neon cần SSL (`?sslmode=require` trong `DATABASE_URL`).
- Id: `String @id @default(uuid())`. Thời gian lưu **UTC**.
- **Xóa mềm** (`deletedAt`) cho `agents`, `workflows`. Mọi truy vấn danh sách phải loại bản ghi đã xóa.
- Ràng buộc: `@@unique([workflowId, position])` · email `@unique`.
- Chỉ mục: `workflow_runs (userId, createdAt DESC)` và `agent_runs (runId, position)`.
- Tạo `workflow_run` + các `agent_runs` trong **một transaction** (`prisma.$transaction`).
- Thay đổi DB **chỉ** qua `prisma migrate dev`. **Không sửa migration đã chạy**; muốn đổi thì tạo migration mới. Sửa schema thì nhắc tôi cập nhật `docs/API.md`.
- `agents.model` chỉ nhận giá trị trong `config/models.ts` (kèm bảng giá). Không cho nhập tự do.
- Chỉ lưu `tokensIn`, `tokensOut`; chi phí ước tính tính trong code.
- **Snapshot:** khi bấm Run, sao chép vào `snapshot` tên workflow và với từng bước: tên Agent, vai trò, system prompt, model, temperature, prompt_template. Sửa/xóa Agent sau này không được làm đổi lịch sử.

---

## 7. API contract

- Thành công: `{ data: ... }`. Danh sách: `{ data: { items, page, limit, total } }` với `?page=&limit=`.
- Thất bại: `{ error: { code, message } }`; `code` là chuỗi ổn định (`VALIDATION_ERROR`, `RUN_LIMIT_EXCEEDED`...).
- Mã HTTP: 200 đọc/sửa · 201 tạo · **202** đã nhận chạy nền · 400 sai dữ liệu · 401 chưa đăng nhập · **404 không có hoặc không thuộc về bạn (không bao giờ 403)** · 409 trùng email · 429 vượt hạn mức.

| Endpoint | Auth | Chức năng |
|---|---|---|
| `GET /api/health` | Không | Kiểm tra backend và kết nối PostgreSQL |
| `POST /api/auth/register`, `/login` | Không | Đăng ký, đăng nhập (trả JWT) |
| `GET /api/auth/me` | Có | User hiện tại |
| `GET /api/models` | Có | Danh sách model được phép |
| `GET, POST /api/agents` · `GET, PATCH, DELETE /api/agents/:id` | Có | CRUD Agent (xóa mềm) |
| `GET, POST /api/workflows` · `GET, PATCH, DELETE /api/workflows/:id` | Có | CRUD Workflow (PATCH gửi toàn bộ danh sách bước) |
| `POST /api/workflows/:id/validate` | Có | `{ valid, errors: [{ code, message, stepPosition? }] }` |
| `POST /api/workflows/:id/runs` | Có | Tạo run, trả **202** + `runId` |
| `GET /api/runs` · `GET /api/runs/:id` | Có | Lịch sử (phân trang) · chi tiết + các bước |

Quy tắc đồng bộ: **cập nhật `docs/API.md` trước khi code.** Zod trong `backend/src/schemas/` là nguồn duy nhất; frontend dùng `z.infer`.

---

## 8. Thực thi Run

**Máy trạng thái:**
- Run: `queued → running → completed | failed`
- Bước: `pending → running → completed | failed | skipped`
- PostgreSQL là nguồn sự thật duy nhất. Executor ghi trạng thái; frontend chỉ đọc qua API.

**Luồng:** `POST …/runs` → xác thực, kiểm tra quyền sở hữu, validate, kiểm tra hạn mức → tạo run (`queued`) + snapshot + các `agent_runs` (`pending`) → **trả 202 ngay** → executor chạy nền từng bước 1 → N, render `prompt_template` (`{{input}}`, `{{steps.N.output}}`), đưa output bước trước vào bước sau.

**Khi một bước lỗi:** bước đó `failed`, các bước sau `skipped`, run `failed`, output các bước trước **giữ nguyên**.

**Bắt buộc:**
- Toàn bộ executor bọc `try / catch / finally` để run **luôn** kết thúc ở `completed` hoặc `failed`. Tác vụ chạy nền không `await` phải tự bắt lỗi.
- Khi server khởi động: quét mọi run `running`/`queued` chuyển sang `failed` ("Server khởi động lại trong quá trình xử lý").
- Retry tối đa 2 lần, chờ tăng dần, **chỉ** với lỗi tạm thời (timeout, mạng, 429, 5xx). **Không** retry 400/401/403 hoặc `PROMPT_TOO_LONG`.

**Giới hạn gợi ý** (để trong `config/limits.ts`, không hard-code):

| Giới hạn | Giá trị |
|---|---|
| Số bước / workflow | tối đa 5 |
| Độ dài input | 2.000 ký tự |
| Timeout mỗi lần gọi LLM | ~60 giây |
| Thời gian tối đa một run | ~5 phút |
| Độ dài prompt đã render | có trần (lỗi `PROMPT_TOO_LONG`) |
| Run đồng thời / user | 1-2 |
| Run mỗi ngày / user | ~20 (vượt thì 429) |

---

## 9. Bảo mật

- **Không bao giờ** đưa API key vào code, log, database hay frontend. Chỉ trong `.env` (đã `.gitignore`); chỉ commit `.env.example`.
- Mật khẩu băm bằng bcrypt/argon2, tối thiểu 8 ký tự. Không trả `password_hash` ra API.
- JWT có hạn dùng. CORS chỉ cho đúng origin của frontend, **không** dùng `*`. Dùng `helmet`; rate limit cho `/auth/login` và `/auth/register`.
- Truy cập tài nguyên người khác trả **404**, thông báo lỗi đăng nhập không lộ email có tồn tại hay không.
- Output của AI là **dữ liệu**, không phải chỉ thị hệ thống. Hiển thị bằng thư viện Markdown an toàn hoặc escape HTML (chống XSS).
- Model chỉ chọn từ danh sách cho phép; luôn đặt `max_tokens` cứng.

---

## 10. Kiểm thử

- Mỗi tính năng mới có **ít nhất một test thành công và một test thất bại**.
- Test dùng `MockLlmClient`; không gọi LLM thật trong test.
- Bộ test tối thiểu: email trùng (409) · mật khẩu sai (401) · A truy cập Agent/Run của B (404) · thiếu tên/prompt, model ngoài danh sách, workflow không có bước (400) · executor 3 bước thành công (cộng dồn token đúng) · bước 2 lỗi (bước 1 giữ output, bước 3 `skipped`) · retry đúng loại lỗi · snapshot không đổi khi sửa/xóa Agent · run `running` bị quét khi khởi động · vượt hạn mức (429) · prompt quá dài.
- Lệnh: `npm test` (backend). Test phải qua trước khi báo "xong".

---

## 11. Frontend

- Mọi cuộc gọi API đi qua `lib/apiClient.ts` (gắn token, chuẩn hóa lỗi). Không `fetch` rải rác trong component.
- **Mọi màn hình có đủ 3 trạng thái:** đang tải (skeleton), rỗng, lỗi. Nút gửi có trạng thái loading và chống bấm đúp.
- Polling Run: gọi `GET /api/runs/:id` mỗi ~1,5 giây; **dừng** khi run ở trạng thái cuối và khi rời trang (dọn `useEffect`).
- Chữ hiển thị tiếng Việt. Dùng design token (màu, font, bo góc) từ thiết kế Figma qua cấu hình Tailwind; **không** viết màu hex hay style inline rải rác.
- Màu trạng thái thống nhất: pending xám · running xanh dương · completed xanh lá · failed đỏ · skipped hổ phách.
- Component nhỏ, tách logic ra hook. Form dùng cùng schema Zod với backend.

---

## 12. Git và cách làm việc

- Mỗi lát cắt một branch: `feat/…`, `fix/…`, `chore/…`. Commit sạch trước khi nhờ AI.
- Commit message: `feat(agents): thêm API tạo agent`. Mỗi commit một ý.
- Sau khi AI sửa: tôi đọc `git diff`. Việc AI làm ngoài kế hoạch sẽ bị bỏ (`git restore`).
- Ghi quyết định vào `docs/decisions.md` (3 dòng: chọn gì, vì sao, loại gì). Nhật ký học vào `docs/learning-log.md`.

---

## 13. Vùng cấm và việc phải hỏi trước

- **KHÔNG viết hoặc sửa code trong `backend/src/executor/`** (và máy trạng thái Run, kiểm tra quyền sở hữu, `LlmClient`) trừ khi tôi yêu cầu cụ thể. Đây là phần tôi tự viết để học; AI chỉ gợi ý, review, viết test.
- Hỏi trước khi: thêm thư viện · đổi schema/migration · đổi API contract · đổi cấu trúc thư mục · đụng tới `config/limits.ts` hoặc `config/models.ts`.
- Không đưa tính năng ngoài MVP (mục 1) vào dù "tiện tay".

---

## 14. Chuẩn bị mở rộng (không làm sớm)

Giữ chỗ để thêm sau MVP mà không phá lõi:
- **Tool** (Web Search, File Reader…): thêm interface `Tool` cạnh `LlmClient`, đăng ký trong `llm/` hoặc `tools/`; executor chỉ gọi qua interface. Tool có rủi ro (gửi email, gọi HTTP) phải có bước người dùng xác nhận.
- **Hàng đợi / SSE:** tách phần "đẩy việc chạy nền" ra hàm riêng để sau này thay bằng BullMQ mà không sửa nghiệp vụ.
- **Xuất file (.md/.docx/.pdf):** thêm service riêng nhận văn bản đã có, không sửa executor.

---

## 15. Định nghĩa "xong" (Definition of Done)

- [ ] Chạy được: ca thành công **và** ca thất bại đều đã thử.
- [ ] `npm test` qua; có test mới cho phần vừa làm.
- [ ] Không `any`, không `console.log`, không số/chuỗi cấu hình hard-code.
- [ ] Truy vấn dữ liệu người dùng đều lọc `userId`; không lộ API key hay `password_hash`.
- [ ] `docs/API.md` khớp với schema Zod.
- [ ] Tôi giải thích lại được từng file vừa đổi (cổng hiểu) và tự sửa được một thay đổi nhỏ.

---

## 16. Mẫu yêu cầu cho AI

```
Đọc RULES.md. Tôi muốn làm: [mô tả một lát nhỏ]. CHƯA viết code.
Hãy đưa: (a) file sẽ sửa/tạo và vì sao, (b) luồng dữ liệu thay đổi thế nào,
(c) cách đơn giản hơn nếu có, (d) chỗ dễ hỏng và cách tôi kiểm chứng.
Chờ tôi duyệt rồi mới viết.
```
