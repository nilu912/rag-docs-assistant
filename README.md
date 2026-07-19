# RAG Document Q&A

A full-stack **Retrieval-Augmented Generation** (RAG) Document Q&A application built with the **MERN stack + TypeScript**. Upload PDF or TXT documents, and ask natural language questions answered strictly from the uploaded content — powered by **MongoDB Atlas Vector Search** and a **multi-provider LLM** layer.

> **Keywords:** RAG · Vector Search · Multi-provider LLM · MERN · TypeScript · Ollama · OpenAI

---

## Features

- **Document ingestion** — upload PDF/TXT files, auto-chunked (~500 words, 50-word overlap) and embedded
- **Vector search** — MongoDB Atlas `$vectorSearch` retrieves the most relevant chunks per query
- **Grounded answers** — LLM answers only from retrieved context, never hallucinates beyond it
- **Multi-provider LLM** — swap between Ollama (local) and OpenAI (cloud) via `.env` or the UI selector, zero code changes required
- **Source citations** — every answer includes which document chunks it was derived from
- **Clean chat UI** — React + TypeScript + Tailwind, with upload progress and collapsible sources panel

---

## Prerequisites

| Requirement | Notes |
|---|---|
| Node.js ≥ 18 | Required for `fetch` built-in |
| MongoDB Atlas | Free M0 cluster is sufficient; Vector Search is included |
| Ollama | For local inference — [install here](https://ollama.com/download) |

---

## 1. Clone & install

```bash
git clone <repo-url>
cd <repo-name>
npm run install:all
```

---

## 2. Configure environment

```bash
cp .env.example server/.env
```

Edit `server/.env`:

```env
# Required
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/ragqa

# LLM provider: "ollama" (default) or "openai"
LLM_PROVIDER=ollama

# Ollama settings (local)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=llama3.1:8b
OLLAMA_EMBED_MODEL=nomic-embed-text

# OpenAI settings (optional)
OPENAI_API_KEY=sk-...
OPENAI_CHAT_MODEL=gpt-4o-mini
OPENAI_EMBED_MODEL=text-embedding-3-small
```

---

## 3. Set up Ollama (local inference)

```bash
# Start the Ollama daemon
ollama serve

# Pull the generation model
ollama pull llama3.1:8b

# Pull the embedding model (lighter, dedicated to embeddings)
ollama pull nomic-embed-text
```

> **Why two models?** `llama3.1:8b` is a chat/generation model. `nomic-embed-text` is purpose-built for producing high-quality semantic embeddings — using a dedicated embedding model gives significantly better retrieval quality.

---

## 4. Set up MongoDB Atlas Vector Search

1. Create a free [MongoDB Atlas](https://cloud.mongodb.com) cluster (M0 is fine).
2. Get your connection string and set `MONGODB_URI` in `server/.env`.
3. After uploading your first document (step 6), create the vector search index:

   **In Atlas UI → Your Cluster → Search → Create Index → JSON editor:**

   ```json
   {
     "fields": [
       {
         "type": "vector",
         "path": "embedding",
         "numDimensions": 768,
         "similarity": "cosine"
       }
     ]
   }
   ```

   - Index name: **`embedding_index`** (must match exactly)
   - Collection: **`chunks`** (in whichever database your URI points to)
   - `numDimensions`: use **768** for `nomic-embed-text`, **1536** for `text-embedding-3-small`

> Vector Search indexes can take 1–2 minutes to become active after creation.

---

## 5. Run in development

Open two terminals:

```bash
# Terminal 1 — backend
npm run dev:server

# Terminal 2 — frontend
npm run dev:client
```

- Frontend: [http://localhost:5173](http://localhost:5173)
- Backend API: [http://localhost:5000/api](http://localhost:5000/api)

---

## 6. Usage

1. Open [http://localhost:5173](http://localhost:5173)
2. Use the **sidebar** to upload a PDF or TXT file
3. Wait for "indexed successfully" — your document chunks are now in MongoDB
4. Type a question in the chat input and press **Enter**
5. The answer appears with a collapsible **Sources** panel showing which chunks were used
6. Use the **LLM Provider** dropdown in the header to switch between Ollama and OpenAI live

---

## API Reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/documents/upload` | Upload a PDF/TXT file (multipart `file` field) |
| `GET` | `/api/documents` | List all indexed documents |
| `DELETE` | `/api/documents/:sourceFile` | Remove all chunks for a document |
| `POST` | `/api/ask` | `{ question: string }` → `{ answer, sources }` |
| `GET` | `/api/config` | Get active LLM provider |
| `POST` | `/api/config` | `{ provider: "ollama" \| "openai" }` — switch provider |
| `GET` | `/api/health` | Health check |

---

## Project Structure

```
/server
  /src
    /providers
      LLMProvider.ts        # Interface — the contract every provider implements
      OllamaProvider.ts     # Local Ollama (llama3.1:8b + nomic-embed-text)
      OpenAIProvider.ts     # OpenAI cloud (gpt-4o-mini + text-embedding-3-small)
      providerFactory.ts    # Returns active provider; handles runtime switching
    /routes
      documents.ts          # Upload / list / delete endpoints
      ask.ts                # Q&A endpoint
      config.ts             # Provider config endpoints
    /models
      Chunk.ts              # Mongoose schema for text chunks + embeddings
    /services
      chunking.ts           # Word-based sliding-window text chunker
      vectorSearch.ts       # $vectorSearch aggregation helper
    server.ts               # Express app entry point
/client
  /src
    /components
      ChatWindow.tsx        # Chat UI with message history and typing indicator
      FileUpload.tsx        # Drag-and-drop upload with progress bar
      ProviderSelector.tsx  # Dropdown to switch LLM provider
      SourcesPanel.tsx      # Collapsible sources citation panel
    /api
      client.ts             # Typed fetch wrappers for all API endpoints
    App.tsx                 # Root layout — sidebar + header + chat
/shared
  types.ts                  # Shared TypeScript types for API shapes
```

---

## Adding a New LLM Provider

1. Create `/server/src/providers/AnthropicProvider.ts` implementing the `LLMProvider` interface
2. Add `"anthropic"` to the `LLMProviderName` union in `shared/types.ts`
3. Add a `case "anthropic":` branch in `providerFactory.ts`
4. Add the relevant env vars to `.env.example`

No changes needed in routes, services, or the frontend.

---

## Build for production

```bash
npm run build
```

Set `NODE_ENV=production` and run `node server/dist/server.js` — the Express server will also serve the compiled Vite client from `client/dist`.
# rag-docs-assistant
