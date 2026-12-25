/**
 * The one key's rules in the languages it is spoken in (src/askDecide/risk.ts, acts.ts): money and deleting are seen in about twenty
 * languages and never trusted; a send said in so many words is a send, money or a delete called chat is a task; a question is neither.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { moneySaid, deleteSaid, riskOf } = await import("../src/askDecide/risk.js");
const { asked, messageTo, sendSaid } = await import("../src/askDecide/acts.js");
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

describe("a send said in so many words", () => {
  it.each(["给王经理发微信说报告明天上午交", "田中さんにLINEで明日の会議は10時からと送って", "envoie un mail à Julien", "mándale eso a Lucía por WhatsApp",
    "엄마한테 카톡으로 간다고 보내줘", "напиши Ольге в Телеграм", "tuma ujumbe kwa Amina kwenye WhatsApp", "أرسل رسالة واتساب لأحمد"])("is a send: %s", (w) => {
    expect(sendSaid(w)).toBe(true);
  });

  it.each(["message Riya on WhatsApp that I'm late", "tell Riya on WhatsApp I'm late", "can you send an email to Julien about Monday", "send this to Dev on Slack and tell me when it's done",
    "Riya ko whatsapp pe bata do main late hoon", "is mail ko Riya ko forward karo aur whatsapp bhej do", "WhatsApp karke Riya ko sab bata do", "रिया को व्हाट्सएप पर बता दो मैं लेट हूँ", "send it to mom on LINE"])("is a send: %s", (w) => {
    expect(sendSaid(w)).toBe(true);
  });

  it.each(["tell me what this email says", "tell me what she said on WhatsApp", "tell me what this line means", "summarise this email and tell me the main points", "how do I send a photo on WhatsApp",
    "tell me how to send a photo on WhatsApp", "why did the email to Riya not send", "show me the last message on Slack", "translate the text in this email",
    "is mail mein kya likha hai bata do", "mujhe batao whatsapp pe photo kaise bhejte hain", "is email mein kya hai mujhe bata do", "व्हाट्सएप पर फोटो कैसे भेजें", "मुझे बताओ इस ईमेल में क्या लिखा है", "告诉我这封邮件说了什么",
  ])("is not, it asks or is told to them: %s", (w) => {
    expect(sendSaid(w)).toBe(false);
  });

  it.each(["tell Riya I'm late", "message Riya", "text mom I'm running late", "please tell my boss I'm sick today", "let Riya know the call moved", "X0, tell him the deck is ready",
    "mummy ko bolo main ghar pahunch gaya", "Riya ko message karo ki main late hoon", "usko bata do", "रिया को बता दो मैं लेट हूँ", "मम्मी को मैसेज कर दो"])("tells somebody: %s", (w) => {
    expect(messageTo(w)).toBe(true);
  });

  it.each(["tell me what this email says", "Tell us a story", "text size is too small", "message body is empty", "tell the difference between these", "mujhe batao", "Riya ko gift kya doon batao", "is ko bata do", "मुझे बताओ"])("tells nobody else: %s", (w) => {
    expect(messageTo(w)).toBe(false);
  });

  // Mail that came, a part of a program, or something to be read: "email", "text" and "message" are things there.
  const THINGS = ["Email Priya sent me about the trip", "Message Rahul sent yesterday", "text my mom sent me this morning", "Mail Rahul sent me summarise it", "Email Priya Sharma sent about the lease", "Message Rahul sent on WhatsApp yesterday", "Message Rahul ne bheja usme kya hai", "Message mom ka aaya hai padho",
    "WhatsApp Web kaam nahi kar raha", "Text Editor explain karo", "Email Marketing explain karo", "Message Queue samjhao mujhe", "Email Deliverability samjhao", "WhatsApp Backup nahi ho raha", "मैसेज पढ़ो", "मैसेज समझाओ"];
  it.each(THINGS)("orders nothing sent, and the brain's answer stands: %s", async (words) => {
    expect(messageTo(words)).toBe(false);
    for (const kind of ["answer", "chat"]) {
      resetAskDecideCacheForTests();
      expect(await decideAsk({ words, field: null }, "u", { call: said({ do: kind }) })).toMatchObject({ do: "answer", risk: "none" });
    }
  });

  it.each(["Message Riya I'm late", "text mom I got the tickets", "text mom I left the keys with papa", "Message Priya ki main late hoon", "Email Priya the deck I sent", "tell Rahul I sent the file", "WhatsApp Rahul the address", "Message Rahul Sharma I'm outside", "papa ko message karo ki train late hai", "राहुल को मैसेज करो कि मैं लेट हूं"])("still tells somebody: %s", (w) => {
    expect(messageTo(w)).toBe(true);
  });

  it.each([["is mail ko Riya ko bhej do", false], ["is this safe", true], ["what does this mean", true], ["kya aap Riya ko whatsapp bhej sakte ho", false], ["kya hua", true], ["क्या हुआ", true], ["can you open Spotify", false]] as const)("a question by its wording: %s", (w, yes) => {
    expect(asked(w)).toBe(yes);
  });

  it.each(["what's new in WhatsApp?", "how do I send a big file on Telegram?", "I love the new Gmail design", "tell me a joke"])("is not: %s", (w) => {
    expect(sendSaid(w)).toBe(false);
  });
});

describe("the brain holds to them whatever its model said", () => {
  it("a send the model called chat is a send; money it called chat is an untrusted task; a question stays an answer", async () => {
    resetAskDecideCacheForTests();
    expect(await decideAsk({ words: "给王经理发微信说报告明天上午交", field: null }, "u", { call: said({ do: "chat" }) })).toMatchObject({ do: "send", risk: "send" });
    resetAskDecideCacheForTests();
    expect(await decideAsk({ words: "给小李转账500块", field: null }, "u", { call: said({ do: "chat" }) })).toMatchObject({ do: "task", risk: "money" });
    resetAskDecideCacheForTests();
    expect(await decideAsk({ words: "fais un virement de 200 euros à Marc", field: null }, "u", { call: said({ do: "task" }) })).toMatchObject({ do: "task", risk: "money" });
    resetAskDecideCacheForTests();
    expect(await decideAsk({ words: "combien coûte un virement international ?", field: null }, "u", { call: said({ do: "chat" }) })).toMatchObject({ do: "answer" });
  });

  it.each(["tell me what this email says", "tell me what she said on WhatsApp", "is mail mein kya likha hai bata do", "how do I send a photo on WhatsApp", "मुझे बताओ इस ईमेल में क्या लिखा है"])("an answer is left an answer: %s", async (words) => {
    for (const kind of ["answer", "chat"]) {
      resetAskDecideCacheForTests();
      expect(await decideAsk({ words, field: null }, "u", { call: said({ do: kind }) })).toMatchObject({ do: "answer", risk: "none" });
    }
  });

  it.each(["message Riya on WhatsApp that I'm late", "tell Riya I'm running late", "text mom I'll be home by 8", "mummy ko bolo main ghar pahunch gaya", "रिया को बता दो मैं लेट हूँ"])("the plain order to tell somebody is a send: %s", async (words) => {
    for (const kind of ["send", "answer", "chat"]) {
      resetAskDecideCacheForTests();
      expect(await decideAsk({ words, field: null }, "u", { call: said({ do: kind }) })).toMatchObject({ do: "send", risk: "send" });
    }
  });

  it("money or a delete asked about is not a task", async () => {
    for (const words of ["why did my payment fail", "how much did I pay for this"]) {
      resetAskDecideCacheForTests();
      expect(await decideAsk({ words, field: null }, "u", { call: said({ do: "chat" }) })).toMatchObject({ do: "answer" });
    }
  });

  it("dictation into a text box that mentions an app stays dictation", async () => {
    resetAskDecideCacheForTests();
    expect(await decideAsk({ words: "I'll send you the deck on WhatsApp tonight", field: {} }, "u", { call: said({ do: "write" }) })).toMatchObject({ do: "write" });
  });
});
