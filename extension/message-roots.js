// 目录和摘记共用消息边界。生成中的 Markdown 和完成后的正文可能没有旧版角色标记。
(() => {
  'use strict';
  const prompt = '[data-message-author-role="user"],[data-turn="user"],[data-chatgpt-user-message],[class~="group/user-message"],.user-message-bubble-color';
  const assistant = '[data-turn-response="answer"],[data-turn-response=""],[data-final-response],' +
    '[data-chatgpt-assistant-response],[data-turn="assistant"],[data-message-author-role="assistant"],' +
    '[data-turn-transcript] [data-response-body],main [data-markdown-animated],main .result-streaming';
  const nonBody = '[data-turn-section^="recap"],[data-turn-section="disclosure"],[data-turn-recap],' +
    '[data-turn-response="reasoning"],[data-turn-response="analysis"],[data-turn-response="tool"],' +
    '[contenteditable]:not([contenteditable="false"]),[role="textbox"]';
  globalThis.RefinedChatGPTMessages = Object.freeze({prompt,assistant,nonBody});
})();
