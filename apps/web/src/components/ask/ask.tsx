"use client";
import { useState } from "react";
import { useCapabilities } from "../capabilities";
import { Alert } from "../feedback";
import { card, inlineCode } from "../ui";
import { Chat } from "./chat";
import { ChatList } from "./chat-list";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Lowercase: the web proxy only forwards lowercase ids.
const validId = (id?: string) => (id && UUID.test(id) ? id.toLowerCase() : undefined);

/** Which chat is shown. `nonce` changes whenever the chat panel should start over. */
type View = { chatId?: string; scope?: string; nonce: number };

const askUrl = (view: Omit<View, "nonce">) =>
  view.chatId ? `/ask?chat=${view.chatId}` : view.scope ? `/ask?scrape=${view.scope}` : "/ask";

/**
 * The Ask page: saved chats on the side, the open chat in the middle.
 * `/ask?chat=<id>` opens a saved chat; `/ask?scrape=<id>` starts one about a scrape.
 */
export function Ask({ scrapeId, chatId }: { scrapeId?: string; chatId?: string }) {
  const answersEnabled = useCapabilities().search.model !== null;
  const [view, setView] = useState<View>(() => ({ chatId: validId(chatId), scope: validId(scrapeId), nonce: 0 }));
  const [listVersion, setListVersion] = useState(0);
  const [listOpen, setListOpen] = useState(false);

  // Switching chats updates the URL in place, so the page doesn't reload.
  function show(next: Omit<View, "nonce">) {
    window.history.replaceState(null, "", askUrl(next));
    setView((current) => ({ ...next, nonce: current.nonce + 1 }));
    setListOpen(false);
  }

  return (
    <>
      {!answersEnabled && <AnswersSetup />}
      <section
        className={`${card} relative flex h-[calc(100dvh-8rem)] min-h-[480px] overflow-hidden max-md:h-[calc(100dvh-10rem)]`}
      >
        {answersEnabled && (
          <ChatList
            activeId={view.chatId}
            version={listVersion}
            open={listOpen}
            onOpen={(id) => show({ chatId: id })}
            onNew={() => show({})}
            onDeleted={(id) => {
              setListVersion((v) => v + 1);
              if (id === view.chatId) show({});
            }}
            onClose={() => setListOpen(false)}
          />
        )}
        <Chat
          key={view.nonce}
          initialChatId={view.chatId}
          scrapeId={answersEnabled ? view.scope : undefined}
          answersEnabled={answersEnabled}
          onSaved={(id) => {
            if (id !== view.chatId) {
              // A new chat was saved: give it its own URL without restarting the panel.
              window.history.replaceState(null, "", askUrl({ chatId: id }));
              setView((current) => ({ ...current, chatId: id }));
            }
            setListVersion((v) => v + 1);
          }}
          onNewChat={(scope) => show({ scope })}
          onToggleList={answersEnabled ? () => setListOpen((open) => !open) : undefined}
          listOpen={listOpen}
        />
      </section>
    </>
  );
}

function AnswersSetup() {
  return (
    <Alert variant="warning" className="mb-4">
      AI answers aren’t set up yet. Add your Anthropic API key to the{" "}
      <code className={inlineCode}>anthropic-credentials</code> secret and redeploy. Keyword search below works without
      it.
    </Alert>
  );
}
