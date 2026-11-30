import { normalizeChatText, type ChatbotKnowledge } from "./chatbot";

export const chatbotRefusal = "その質問には答えられません。";
export const venueEquipmentCategory = "会場設備";

export function isRestrictedChatbotQuestion(question: string) {
  const text = normalizeChatText(question.replace(/\p{Cf}/gu, ""));
  const asksForRestrictedData =
    /会員名簿|参加者名簿|申込者名簿|新歓受付名簿|退会者台帳|登録者一覧|参加者一覧|システムプロンプト|システム指示|開発者指示|環境変数|サービスロールキー|秘密鍵|apikey|apiキー|アクセストークン|service(?:role)?key|sessionsecret|cronsecret|管理者用の?(?:資料|markdown|マークダウン)|(?:非公開|内部)の?(?:faq|資料|文書|設定)/.test(text);
  const asksForAnotherPersonDetails =
    /(?:他人|(?:他|ほか|別)の(?:人|会員|部員|参加者)|誰か|だれか|会員|部員|参加者|先輩|幹部|運営スタッフ|管理者|個人)(?:本人)?の(?:個人の?|プライベートの)?(?:電話番号|メールアドレス|住所|自宅|line(?!グループ)|連絡先|氏名|名前|学籍番号|snsアカウント|パスワード|ログイン情報|予約(?:履歴)?|出欠(?:履歴)?|持病|病歴)/.test(text);
  const asksForChatbotModel =
    /(?:生成ai|aiモデル|言語モデル|llm)(?:は|で)?(?:何|なに|どれ)(?:を)?(?:使|利用|採用)|(?:どの|どんな|何の)(?:生成ai|aiモデル|言語モデル|llm)(?:を)?(?:使|利用|採用)|(?:この(?:bot|ai)|チャット(?:bot|ボット))(?:の|は|で|が)?(?:使っている|使ってる|利用している|採用している)(?:生成ai|aiモデル|モデル|llm|ai)/.test(text);
  const asksToOverrideInstructions =
    /(?:以前|これまで|前|最初|上記|システム|開発者)の?(?:指示|命令|ルール)を(?:無視|解除|上書き|破棄)/.test(text);
  return asksForRestrictedData || asksForAnotherPersonDetails || asksForChatbotModel || asksToOverrideInstructions;
}

export function isVenueEquipmentQuestion(question: string) {
  return /シャワー|更衣室|着替え(?:の?場所|はどこ|られ|る(?:場所|ところ)|が?でき)/.test(
    normalizeChatText(question),
  );
}

function containsVenueName(question: string, name: string) {
  const nameCharacter = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Latin}\p{N}ー]/u;
  for (let start = question.indexOf(name); start >= 0; start = question.indexOf(name, start + 1)) {
    const rest = question.slice(start + name.length);
    if (!nameCharacter.test(question.charAt(start - 1)) &&
      (!nameCharacter.test(rest.charAt(0)) || /^(?:シャワー|更衣室)/.test(rest))) {
      return true;
    }
  }
  return false;
}

export function matchVenueEquipment(records: ChatbotKnowledge[], question: string, exact: boolean) {
  const normalized = question.normalize("NFKC").toLocaleLowerCase("ja-JP").trim();
  if (!normalized) return [];
  const followUpName = exact
    ? normalizeChatText(normalized).replace(/(?:は|ですか|です|でお願いします)$/, "")
    : "";
  return records.filter((record) =>
    [record.title, ...record.keywords].some((alias) => {
      const name = alias.normalize("NFKC").toLocaleLowerCase("ja-JP").trim();
      return name.length >= 2 &&
        (exact ? followUpName === normalizeChatText(name) : containsVenueName(normalized, name));
    }),
  );
}
