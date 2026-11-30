<p align="center"><img src="assets/icon-512.png" width="96" alt="Bayya3 logo"></p>

# Bayya3 (بيّاع): an AI salesperson that sells on its own, on WhatsApp

**Infer-a-thon with Superlinked, track: Agentic Businesses. Solo entry by Mostafa Elafify.**

A customer messages a small store on WhatsApp. Bayya3 greets them like an Egyptian salesperson, finds out what they need, recommends from the catalog, answers "غالي" (too expensive), negotiates inside limits the owner sets, and closes the sale with a confirmed order: items, discount, shipping and total, ready for the owner to fulfil. No menus, no buttons. Short messages, typing delays, Egyptian dialect.

- Live demo: https://mostafa-elafify.github.io/bayya3/ (static GitHub Pages build, see "Demo modes" below)
- Demo video (Egyptian Arabic narration, English technical terms): **VIDEO_URL**
- Source: https://github.com/mostafa-elafify/bayya3

## What it does

1. **Understands a customer's own words.** "البطارية بتخلص قبل الضهر" ("my battery dies before noon") finds the power bank without the words "power bank".
2. **Recommends and asks.** If it needs the phone model (iPhone 15, Galaxy S24) before it can pick a case or charger, it asks, then continues the same search.
3. **Handles price objections in four steps.** Value first, then small discounts, then the owner's maximum. It says "last price" only at the last step.
4. **Upsells once.** After the customer accepts, it offers one matching accessory (a cable with a charger, a screen protector with a case), only if it fits the same phone.
5. **Closes.** It collects name, area and phone, then produces the order card. The sale shows up in the owner panel.
6. **Owner panel.** Max discount, minimum margin over cost, tone (friendly, professional, street), agent name, editable prices, and a list of closed sales with revenue and discounts given.

The simulator is a WhatsApp-style chat. A judge can negotiate with it directly. The "Agent brain" panel next to the chat shows, for every message, what SIE matched and what the agent decided.

## How it uses SIE

SIE (Superlinked Inference Engine) does the language understanding. The app has no keyword menus and no hand-written product lookup.

| Where | SIE call | Model |
| --- | --- | --- |
| Customer message to intent (greeting, "too expensive", "last price", accept, reject, delivery question...) | `encode` the message, cosine against ~100 exemplar phrases per intent | `BAAI/bge-m3` or `intfloat/multilingual-e5-small` |
| Customer need to product (semantic retrieval over the catalog) | `encode` the message, cosine against product vectors (Arabic + English name, description and "what customers say" phrases) | `BAAI/bge-m3` (Serverless) or `intfloat/multilingual-e5-small` (self-hosted) |
| Optional: re-rank the top products | `score` with a cross-encoder when `SIE_RERANKER` is set | `BAAI/bge-reranker-v2-m3` |

Catalog and intent vectors are computed once with SIE (`npm run vectors`, stored in `data/`). At runtime there is one SIE `encode` call per customer message. `api/sie.js` is the whole SIE client: it talks to **SIE Serverless** (`https://api.superlinked.com`) with `SIE_API_KEY`, or to a self-hosted open-source `sie-server` by changing `SIE_BASE_URL`. The code does not change.

Product matching is hybrid. SIE similarity is the main signal. A small, readable rule adds a bonus for the product family the customer literally names and enforces phone compatibility (an iPhone 15 case is never offered to a Galaxy S24 owner).

## How it works, in plain language

SIE turns a sentence into a list of numbers that captures its meaning. Two sentences with similar meaning get similar numbers, even in different words or dialects. Bayya3 turns every product and every typical customer phrase into numbers once, and then turns each new customer message into numbers and finds the closest ones. That is how it knows "غالي اوي" means price objection and "عاوز حاجة اشحن بيها في العربية" means car charger.

Deciding what to *do* with that understanding is not left to a model. `src/agent.js` is a short, readable sales policy: ask, recommend, handle objection, offer, upsell, close. The owner's discount limit and minimum margin are enforced in code when prices are computed (`floorPrice` and `priceCart`), so no customer can talk the agent below the owner's floor, whatever they say.

```
customer message
   |  SIE encode (bge-m3)
   v
 intent match  +  product match (+ compatibility and family rules)
   |
   v
 sales policy (ask / recommend / negotiate within limits / upsell / close)
   |
   v
 short Egyptian-Arabic messages with typing delays  ->  order card  ->  owner panel
```

## Demo modes (what the live link runs)

- **Live link (GitHub Pages)** is a static site, so it has no server and no SIE key. It runs the labelled **Offline fallback** matcher (the badge says so). The catalog and intent vectors in `data/` were computed with real SIE, but customer messages on the static page are matched by the local fallback.
- **Full SIE mode** is `npm start` with either a self-hosted open-source `sie-server` or an `SIE_API_KEY` for SIE Serverless (see Run it). The badge then reads "SIE" and every customer message is one SIE `encode` call. The demo video is recorded in this mode.
- **Replies**: by default the agent writes its own Egyptian-Arabic templates. In the owner panel a judge can paste an OpenAI-compatible key (Groq, OpenRouter, OpenAI, Gemini) to switch on **LLM phrasing**. The key stays in the browser's localStorage. On a server, set `LLM_API_KEY` (and optionally `LLM_BASE_URL`, `LLM_MODEL`).

## LLM phrasing, with guardrails in code

SIE and the sales policy decide everything: intent, product, negotiation step, discount, floor, stock. They produce a draft reply. The LLM only rewrites that draft in natural dialect, using the last turns. It never sets a number. Every number in its output must already be in the draft, the customer's message or the catalog, otherwise the output is discarded and the template is sent. Timeouts and malformed output fall back to the template too. So the floor price, max discount and margin cannot be moved by the model or by the customer.

## Run it

Needs Node 20 or newer. No dependencies.

```bash
git clone https://github.com/mostafa-elafify/bayya3.git
cd bayya3
export SIE_API_KEY=sk-sie-...        # free credits at https://console.superlinked.com
npm run vectors                       # embeds the catalog and intents with SIE (once)
npm start                             # http://localhost:3000
```

Without a key the page still opens and works in a clearly labelled offline fallback (a local character n-gram model instead of SIE), so you can always try the conversation flow. The badge at the top right says which mode you are in.

Self-hosted SIE instead of Serverless:

```bash
uv venv --python 3.12 .venv && . .venv/bin/activate && uv pip install sie-server
sie-server serve --device cpu --port 8765 --models intfloat/multilingual-e5-small
SIE_BASE_URL=http://127.0.0.1:8765 SIE_MODEL=intfloat/multilingual-e5-small npm run vectors && npm start
```

Tests: `node tests/llm.mjs` checks the LLM number guard. `npm test` runs three scripted conversations through the agent (offline mode) and prints each decision.

## Project layout

```
index.html, assets/        the WhatsApp-style simulator, owner panel, how-it-works tab
src/agent.js               sales policy, negotiation ladder, pricing and floor enforcement
src/semantic.js            SIE-backed (and offline) semantic index
src/text.js                Egyptian Arabic normalisation
data/catalog.js            seed store: 29 phone and mobile accessories, prices in EGP
data/intents.js            intent exemplar phrases
src/llm.js                 optional LLM phrasing layer with the number guard
data/vectors.*.json        catalog and intent vectors computed with SIE (committed: intfloat/multilingual-e5-small, from a self-hosted sie-server)
api/sie.js, server.js      SIE client and a zero-dependency server
scripts/build-vectors.mjs  one-time embedding job
tests/sim.mjs              scripted conversations
```

## AI assistance disclosure

This project was designed and written by an AI assistant (Instinct) working on behalf of Mostafa Elafify, who chose the idea ("something that sells instead of salespeople") and directed the work. The AI assistant wrote the code, the seed catalog, this README and the demo narration (text-to-speech), and recorded the demo. SIE (Superlinked Inference Engine) is used for all language understanding and retrieval. By default the agent has no generative LLM: replies are written Egyptian-Arabic templates chosen by the sales policy. An optional LLM layer (off unless a key is provided) only rephrases those replies, under the number guard described above.

## Honest limits

- The store, catalog and prices are seed data for the demo. Orders are stored in the browser (localStorage), not sent to WhatsApp Business yet. The simulator replaces the WhatsApp channel; connecting the WhatsApp Business API means forwarding messages to the same `respond()` function.
- Without an LLM key, replies are templates with variation, so long conversations can start to sound repetitive. The LLM phrasing layer fixes that but has only been tested against a mocked endpoint so far.
- The SIE Serverless signup for this account was refused ("We could not approve this signup"), so the committed vectors come from self-hosted SIE with a small model. `npm run vectors` with a key gives `BAAI/bge-m3` vectors.
- Customer phone numbers and names are only kept in the browser.

MIT license.
