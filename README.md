# CareThread

**Understand the whole case. Find what remains unfinished. Help the right person move it forward.**

An AI workspace that connects scattered medical records into one case, finds unfinished follow-up work, and helps care teams close it with real evidence. Built for a healthcare AI hackathon. **All patient data in this project is fictional.** Nothing here is clinically validated or approved for real use.

## Team

| | GitHub | Area |
|---|---|---|
| Sidd | [@Sidd-solves](https://github.com/Sidd-solves) | UI, frontend, and the user-facing AI (assistant, drafts, explanations) |
| Teammate | [@StinkyIndian1](https://github.com/StinkyIndian1) | Engine, AI extraction pipeline, rules and backend |

## Run it

```bash
npm install
cp .env.example .env.local   # add your own keys
npm run dev                  # http://localhost:3000
```

## Ground rules

See [CLAUDE.md](CLAUDE.md): who owns which folders, branch and PR rules, the frontend/engine API, the shared data contract ([src/shared/types.ts](src/shared/types.ts)) and the product rules. Claude Code reads that file automatically, so both teammates' AI assistants follow the same rules.
