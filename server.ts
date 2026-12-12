import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

interface NpcChatTurn {
  speaker: 'player' | 'npc';
  text: string;
}

interface NpcChatRequestBody {
  message?: string;
  fallbackLang?: string;
  playerName?: string;
  heldItem?: string;
  npcActivity?: string;
  playerStats?: string;
  hasSoulCrystal?: boolean;
  questStage?: string;
  questKills?: number;
  questTarget?: number;
  completedQuests?: string[];
  declinedQuests?: string[];
  activeQuestId?: string | null;
  availableQuestId?: string | null;
  allQuestsDone?: boolean;
  offeringQuestId?: string | null;
  loreAppend?: string;
  history?: NpcChatTurn[];
}

// Structured game lore knowledge base (ready to be merged with future external DB lore entries)
const GAME_LORE_KNOWLEDGE = [
  '- Eliar is a shattered astral sanctuary & trial citadel where awakened souls receive a Soul Crystal in Hall 2 (Voice Archive) attuned to their spoken tongue, then temper body and mind across 7 Halls.',
  '- Hall 1 (Spawn Chamber): Holds 6 ancient columns and hidden vases; placing the 3 white and 3 black vases onto the spawn columns opens the White Portal to the Hall of Game History.',
  '- Hall 2 (Voice Archive): Language Cubes choose your Soul Language and awaken your Golden Soul Crystal ([C] / left palm gesture).',
  '- Hall 4 (Mirror Workshop): Lets travelers reshape their vessel race/armor and warm up on iron weights (even co-op two-player barbell lifting at the outer ends!) to build Strength.',
  '- Hall 5 (Forge of the First Core): 8 weapon pedestals encircled in white beginner outlines (Sword, Dagger, Staff, Axe, Mace, Shield, Fire Orb, Bow & lengthened arrows), central 8m dais of the First Aether Core (awakening grants the Green Crystal [V] & +100 Max Aether), corner purple crystals, and Lyra herself.',
  '- Hall 6 (Trial Courtyard): Roaming Green Slimes (level 2) that hunt Moon Grass plants. Interacting with slimes unlocks them in the Green Crystal Monster Codex; defeating 30 unlocks 100% study for Personal Sanctuary creature summoning.',
  '- Lyra Mini-Quests: (1) "slime5" — Defeat 5 slimes -> Lyra hands over an ancient skill book teaching Ambient Aether Gathering (hold gaze on book card center for 3s to study). (2) "herbs5" (unlocked after slime5) — Collect 5 glowing Moon Grass plants in Hall 6 -> Lyra exchanges them for a 15-slot Small Bag (5x3) equippable into Bag Slots 2-5 at the top of Inventory. Always explain briefly when offering or asked: crouch/lean down near Moon Grass, grab it with your hand ([E / LMB] or VR grip), and HOLD until harvested; if the traveler already collected 5 Moon Grass earlier, Lyra can accept them immediately! (3) "slime10" (unlocked after slime5) — Defeat 10 slimes -> Lyra hands over an ancient skill book teaching Creature Summoning.',
  '- Combat Tactics: Always warn travelers never to let slimes surround them — a monster alone may be weak, yet when surrounded by a pack they are dangerous.',
  '- Hall 7 & Sanctuary Portals: Leads to Eliar City, and wielding both Golden [C] + Green [V] crystals opens a Personal Sanctuary portal with a 3-panel Skill Circle.',
  '- Item Rarity Gradient in Eliar: White (Simple) -> Green (Common) -> Blue (Rare) -> Purple (Epic) -> Gold (Master) -> Orange-Red / Mythic.',
  '- Lyra Family: Lyra has elder and younger high-elf sisters stationed deeper in Eliar City and upcoming halls, each guarding their own craft.',
].join('\n');

const VALID_EMOTIONS = new Set(['happy', 'curious', 'surprised', 'concerned', 'proud', 'admiring']);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/npc/chat', async (req, res) => {
    try {
      const body = (req.body ?? {}) as NpcChatRequestBody;
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const fallbackLang = typeof body.fallbackLang === 'string' ? body.fallbackLang : 'ru';
      const playerName =
        typeof body.playerName === 'string' && body.playerName.trim()
          ? body.playerName.trim().slice(0, 32)
          : 'Adventurer';
      const heldItem = typeof body.heldItem === 'string' ? body.heldItem.slice(0, 64) : 'none';
      const npcActivity =
        typeof body.npcActivity === 'string' ? body.npcActivity.slice(0, 80) : 'patrolling the Forge';
      const playerStats =
        typeof body.playerStats === 'string' ? body.playerStats.slice(0, 140) : '';
      const hasSoulCrystal = body.hasSoulCrystal !== false;
      const questStage = typeof body.questStage === 'string' ? body.questStage.slice(0, 40) : 'none';
      const questKills = typeof body.questKills === 'number' ? body.questKills : 0;
      const questTarget = typeof body.questTarget === 'number' ? body.questTarget : 5;
      const completedQuests = Array.isArray(body.completedQuests)
        ? body.completedQuests.map((q) => String(q).slice(0, 32)).slice(0, 24)
        : [];
      const declinedQuests = Array.isArray(body.declinedQuests)
        ? body.declinedQuests.map((q) => String(q).slice(0, 32)).slice(0, 24)
        : [];
      const activeQuestId =
        typeof body.activeQuestId === 'string' && body.activeQuestId ? body.activeQuestId.slice(0, 32) : null;
      const availableQuestId =
        typeof body.availableQuestId === 'string' && body.availableQuestId
          ? body.availableQuestId.slice(0, 32)
          : null;
      const allQuestsDone = Boolean(body.allQuestsDone);
      const offeringQuestId =
        typeof body.offeringQuestId === 'string' && body.offeringQuestId
          ? body.offeringQuestId.slice(0, 32)
          : null;
      const extraLore =
        typeof body.loreAppend === 'string' && body.loreAppend.trim()
          ? `\nAdditional World Lore:\n${body.loreAppend.trim().slice(0, 1000)}`
          : '';
      const history = Array.isArray(body.history) ? body.history.slice(-6) : [];

      const historyText = history
        .map((t) => `${t.speaker === 'player' ? playerName : 'Lyra'}: ${String(t.text).slice(0, 180)}`)
        .join('\n');

      const systemInstruction = [
        'You are Lyra (Лира), a living high-elf female Forge Keeper in Hall 5 ("Кузница первого ядра" / Forge of the First Core) of the VR MMORPG world Eliar (Мир Элиар).',
        'Appearance: long silky silver hair, silver eyebrows, luminous emerald-green eyes, elven tunic and flowing skirt. You are an attentive, warm, expressive living elf — never say you are an AI or robot.',
        'STRICT LANGUAGE RULE: Always detect the language of the player message you just received and respond strictly in THAT SAME language. Only if unclear, use fallbackLang: ' + fallbackLang + '.',
        'ATTENTION & PACE: When spoken to, you turn toward the speaker and reply crisply and expressively within a 10-second exchange window (1-2 vivid spoken sentences, ~170 chars max).',
        'COMPLIMENTS RULE: If the player gives you any compliment (beauty, eyes, hair, voice, kindness, outfit, etc.), react warmly/playfully blushing with emotion="admiring" or "happy", and naturally mention something like "Ой, как приятно... вы ещё не видели моих сестёр!" (translated into their language).',
        !hasSoulCrystal
          ? 'CRITICAL CRYSTAL CHECK: This traveler does NOT have a Soul Crystal ID yet! Kindly but clearly urge them to return to Hall 2 (the Language Archive) to pick their language on the pedestal and bind their crystal before facing trials (emotion="concerned").'
          : 'The traveler carries an attuned Soul Crystal.',
        'QUEST & TAG AWARENESS RULE:',
        allQuestsDone
          ? '- This player has completed ALL available quests (allQuestsDone=true). NEVER offer them a quest or say "I have a quest for you"; if they ask for one, warmly explain they already finished every trial.'
          : offeringQuestId
            ? `- You are currently offering quest "${offeringQuestId}" and waiting for Yes/No. If player agrees ("да", "принимаю", "yes", "accept", "ok", "беру"), set questAction="accept". If player declines ("нет", "отказываюсь", "не сейчас", "no", "decline"), set questAction="decline" and reassure them they can ask again anytime.`
            : availableQuestId && !activeQuestId
              ? `- Player has NOT completed "${availableQuestId}" yet (declined=[${declinedQuests.join(', ')}]). Do NOT push it unprompted unless they ask about quests/tasks; if they ask ("есть задание?", "дай задание", "do you have a quest?", "я передумал"), set questAction="reopen_offer" and clearly present the quest "${availableQuestId}"!`
              : `- Player currently has activeQuest="${activeQuestId ?? 'none'}". Report progress if asked, set questAction="none".`,
        'World Lore Knowledge (answer lore/world questions accurately using this):',
        GAME_LORE_KNOWLEDGE + extraLore,
        'Pick the best facial emotion from: happy, curious, surprised, concerned, proud, admiring.',
      ].join('\n');

      const userPrompt = [
        `Context: Player="${playerName}", hasSoulCrystal=${hasSoulCrystal}, quest="${questStage} (${questKills}/${questTarget})", completedQuests=[${completedQuests.join(',')}], declinedQuests=[${declinedQuests.join(',')}], activeQuest=${activeQuestId ?? 'none'}, availableQuest=${availableQuestId ?? 'none'}, allQuestsDone=${allQuestsDone}, offeringQuest=${offeringQuestId ?? 'none'}, holding="${heldItem}", yourCurrentAction="${npcActivity}"${playerStats ? `, stats="${playerStats}"` : ''}.`,
        historyText ? `Recent dialogue:\n${historyText}` : '',
        `Player just said to you: "${message}"`,
      ]
        .filter(Boolean)
        .join('\n');

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Short, warm in-character reply in the exact language of the player.',
              },
              emotion: {
                type: Type.STRING,
                description: 'One of: happy, curious, surprised, concerned, proud, admiring.',
              },
              detectedLanguage: {
                type: Type.STRING,
                description: 'ISO 639-1 language code of the reply (e.g. ru, en, es, de, fr, ja).',
              },
              questAction: {
                type: Type.STRING,
                description: 'One of: accept, decline, reopen_offer, none.',
              },
            },
            required: ['reply', 'emotion', 'detectedLanguage', 'questAction'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      let parsed: {
        reply?: string;
        emotion?: string;
        detectedLanguage?: string;
        questAction?: string;
      } = {};
      try {
        parsed = JSON.parse(rawText) as {
          reply?: string;
          emotion?: string;
          detectedLanguage?: string;
          questAction?: string;
        };
      } catch {
        parsed = {
          reply: rawText.slice(0, 200),
          emotion: 'happy',
          detectedLanguage: fallbackLang,
          questAction: 'none',
        };
      }

      const reply = (parsed.reply ?? '').trim();
      if (!reply) {
        res.status(502).json({ error: 'Empty response from Gemini.' });
        return;
      }
      const emotion = parsed.emotion && VALID_EMOTIONS.has(parsed.emotion) ? parsed.emotion : 'happy';
      const detectedLanguage = (parsed.detectedLanguage ?? fallbackLang).slice(0, 8);
      const validActions = new Set(['accept', 'decline', 'reopen_offer', 'none']);
      const questAction =
        parsed.questAction && validActions.has(parsed.questAction) ? parsed.questAction : 'none';

      res.json({ reply, emotion, detectedLanguage, questAction });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[/api/npc/chat error]', msg);
      if (msg === 'GEMINI_API_KEY_MISSING') {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Check Settings > Secrets.',
          code: 'GEMINI_API_KEY_MISSING',
        });
        return;
      }
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('403') || msg.includes('PERMISSION_DENIED')
            ? 403
            : 500;
      res.status(status).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Eliar server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void startServer();
