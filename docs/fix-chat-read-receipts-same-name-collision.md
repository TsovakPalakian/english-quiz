# Fix Plan: Same-Name Member Collision in Chat Read Receipts and Unread Counters

> <span style="color: red; font-weight: bold;">WARNING / ВНИМАНИЕ</span>:
> This fix strictly and exclusively touches chat member resolution and read receipt emission logic.
> No adjacent modules, UI layout, bubble geometry, database schemas, or learning subsystems are modified.

## Context and Root Cause
In real-time chat between accounts sharing the identical display name (e.g. Teacher `Tsovak Palakian` and Student `Tsovak Palakian`), server functions `member(actor)`, `summary(account)`, and `message(row, account)` contained fallback name matching (`m.name === actorName` / `item.name === acc`).
Because the Student member was returned first from SQLite, any read or status action performed by the Teacher resolved to the Student. Consequently:
1. Teacher's `unread_personal` counter in SQLite was never cleared to 0 upon reading messages and continued to accumulate indefinitely (reaching 135 unread messages).
2. Teacher's `read_personal` cursor remained stuck at 0.
3. Student's messages were never flagged as read by Teacher (`readAll === false`), keeping checkmarks stuck at a single grey checkmark (`✓`) in both full-page and mini chat.

## Itemized Checklist
- 🟩 Stage 1: Create documentation artifact in docs/
- 🟩 Stage 2: Modify member resolution in ChatRoom to match strictly by ID, canonical numeric ID, and login, removing name-based matching
- 🟩 Stage 3: Ensure read receipt emission in direct chats broadcasts to all room members
- 🟩 Stage 4: Add regression test covering accounts with identical names verifying unread reset and bidirectional double checkmarks
- 🟩 Stage 5: Build production assets (`npm run build:preview`)
- 🟩 Stage 6: Verify all targeted tests exit with code 0
- 🟩 Stage 7: Workspace hygiene and final summary with commit message
