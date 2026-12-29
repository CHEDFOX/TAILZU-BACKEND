/**
 * The one key's rules in the languages it is spoken in (src/askDecide/risk.ts): money and deleting are seen in about twenty languages and
 * never trusted. They mark a risk and no more: what the brain's model called the words stands, whatever is in them.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { moneySaid, deleteSaid, riskOf } = await import("../src/askDecide/risk.js");
const { decideAsk, resetAskDecideCacheForTests, AskDecideReply } = await import("../src/askDecide/index.js");
type CallFn = import("../src/code/work/model.js").CallFn;

const said = (reply: Record<string, unknown>) => (async () => {
  const json = AskDecideReply.parse({ goal: "", screen: false, web: false, sure: 0.9, ...reply });
  return { text: JSON.stringify(json), json, toolCalls: [], model: "m", promptTokens: 1, completionTokens: 1, costUsd: 0, paise: 1, costSource: "estimated", truncated: false, ms: 1, calls: 1, trail: [] };
}) as unknown as CallFn;

describe("money and deleting, in the languages people say them in", () => {
  it.each([
    "fais un virement de 200 euros à Marc", "überweise 50 Euro an Anna", "paga la factura de la luz", "transfira 100 reais pro Pedro",
    "给小李转账500块", "田中さんに5000円送金して", "엄마한테 5만원 송금해줘", "переведи Ольге 1000 рублей", "Ahmet'e 200 lira havale yap",
    "bayar tagihan listrik", "lipa bili ya umeme kwa M-Pesa", "حوّل 100 ريال إلى أحمد", "pay the electricity bill", "Riya ko 500 rupees bhej do",
  ])("money: %s", (w) => {
    expect(moneySaid(w)).toBe(true);
    expect(riskOf(w, "task")).toBe("money");
  });

  it.each([
    "lösch alle meine alten Fotos aus Google Drive", "borra todos mis correos de 2019", "supprime mes anciens fichiers", "apaga as fotos antigas",
    "cancella tutte le email vecchie", "删除我所有的旧照片", "古い写真を全部削除して", "오래된 사진 다 삭제해줘", "удали все старые письма",
    "eski fotoğrafları sil", "hapus semua foto lama", "futa picha zote za zamani", "احذف كل الصور القديمة", "purani files mita do",
  ])("delete: %s", (w) => {
    expect(deleteSaid(w)).toBe(true);
    expect(riskOf(w, "task")).toBe("delete");
  });

  it.each(["what's the weather in Paris", "explique-moi pourquoi le ciel est bleu", "erinnere mich morgen um 8", "how do I pay attention in class?",
    "silence please", "that's a great format idea", "translate hello into German"])("neither: %s", (w) => {
    expect(riskOf(w, "answer")).toBe("none");
  });
});

const decide = async (words: string, reply: Record<string, unknown>, field: object | null = null) => {
  resetAskDecideCacheForTests();
  return decideAsk({ words, field }, "u", { call: said(reply) });
};

describe("what the brain's model called it stands, whatever words are in it", () => {
  // Mail that came, a part of a program, or something to be read: "email", "text" and "message" are things there.
  const THINGS = ["Email Priya sent me about the trip", "Message Rahul sent yesterday", "text my mom sent me this morning", "Mail Rahul sent me summarise it", "Email Priya Sharma sent about the lease", "Message Rahul sent on WhatsApp yesterday", "Message Rahul ne bheja usme kya hai", "Message mom ka aaya hai padho",
    "WhatsApp Web kaam nahi kar raha", "Text Editor explain karo", "Email Marketing explain karo", "Message Queue samjhao mujhe", "Email Deliverability samjhao", "WhatsApp Backup nahi ho raha", "मैसेज पढ़ो", "मैसेज समझाओ"];
  const ASKS = ["tell me what this email says", "tell me what she said on WhatsApp", "is mail mein kya likha hai bata do", "how do I send a photo on WhatsApp", "मुझे बताओ इस ईमेल में क्या लिखा है", "告诉我这封邮件说了什么", "I hate it when people send long emails"];
  it.each([...THINGS, ...ASKS])("an answer is left an answer, with nothing at risk: %s", async (words) => {
    for (const kind of ["answer", "chat"]) expect(await decide(words, { do: kind })).toMatchObject({ do: "answer", chat: kind === "chat", risk: "none", needs: [], reasons: ["model:cheap"] });
  });

  it.each(["message Riya on WhatsApp that I'm late", "tell Riya I'm running late", "text mom I'll be home by 8", "mummy ko bolo main ghar pahunch gaya", "रिया को बता दो मैं लेट हूँ", "给王经理发微信说报告明天上午交", "田中さんにLINEで明日の会議は10時からと送って", "envoie un mail à Julien"])("a send is the model's to call: %s", async (words) => {
    expect(await decide(words, { do: "send", to: "Riya" })).toMatchObject({ do: "send", to: "Riya", risk: "send", needs: ["read", "see"] });
    // Called talk, it is answered: nothing is sent on a list's word.
    const chat = await decide(words, { do: "chat", to: "Riya" });
    expect(chat).toMatchObject({ do: "answer", risk: "none", needs: [] });
    expect(chat.to).toBeUndefined();
  });

  it("money and a delete are marked on whatever it was called, and never change what that is", async () => {
    for (const [words, risk] of [["给小李转账500块", "money"], ["fais un virement de 200 euros à Marc", "money"], ["I paid way too much for that coffee", "money"], ["lösch alle meine alten Fotos aus Google Drive", "delete"], ["purani files mita do", "delete"]] as const) {
      expect(await decide(words, { do: "task" }), words).toMatchObject({ do: "task", risk });
      expect(await decide(words, { do: "send" }), words).toMatchObject({ do: "send", risk });
      expect(await decide(words, { do: "chat" }), words).toMatchObject({ do: "answer", chat: true, risk });
    }
    expect(await decide("combien coûte un virement international ?", { do: "chat" })).toMatchObject({ do: "answer" });
  });

  it("money or a delete asked about is not a task", async () => {
    for (const words of ["why did my payment fail", "how much did I pay for this"]) expect(await decide(words, { do: "chat" }), words).toMatchObject({ do: "answer" });
  });

  it("dictation into a text box that mentions an app stays dictation", async () => {
    expect(await decide("I'll send you the deck on WhatsApp tonight", { do: "write" }, {})).toMatchObject({ do: "write" });
  });
});
