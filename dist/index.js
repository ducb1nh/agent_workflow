import express from "express";
const app = express();
const PORT = 3000;
app.use(express.json());
app.get("/health", (_req, res) => {
    res.json({ data: { ok: true } });
});
app.listen(PORT, () => {
    console.log(`Backend listening on http://localhost:${PORT}`);
});
//# sourceMappingURL=index.js.map