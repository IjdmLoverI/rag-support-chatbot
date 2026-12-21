import { ApiError, type Source, type WidgetApi, type WidgetConfig } from "./api";
import { themeFrom } from "./color";
import { icons } from "./icons";
import { citedSources, renderAnswer } from "./render";
import { SessionStore, type StoredMessage, type StoredState } from "./store";
import { widgetCss } from "./styles";

export interface WidgetOptions {
  botId: string;
  apiBase: string;
  mode: "floating" | "inline";
  target: HTMLElement | null;
  position: "left" | "right";
  color: string | null;
  greeting: string | null;
  title: string | null;
  suggestions: string[];
  openOnLoad: boolean;
}

type Attrs = Record<string, string | boolean | undefined>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key === "html") el.innerHTML = String(value);
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined) el.append(child);
  return el;
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export class ChatWidget {
  private readonly shadow: ShadowRoot;
  private readonly wrap: HTMLDivElement;
  private readonly panel: HTMLElement;
  private readonly launcher: HTMLButtonElement | null;
  private readonly body: HTMLDivElement;
  private readonly announcer: HTMLDivElement;
  private readonly store: SessionStore;
  private readonly state: StoredState;
  private readonly floating: boolean;
  private readonly mobileQuery = window.matchMedia("(max-width: 640px)");
  private log!: HTMLDivElement;
  private input!: HTMLTextAreaElement;
  private sendButton!: HTMLButtonElement;
  private counter!: HTMLSpanElement;
  private busy = false;
  private abort: AbortController | null = null;
  private savedOverflow: string | null = null;
  /** Bumped by "new conversation" so a stream that was cut off cannot write into the new one. */
  private generation = 0;
  /** The bot message still streaming; a re-rendered log (after the handoff view) takes it along. */
  private streaming: HTMLElement | null = null;

  constructor(
    private readonly options: WidgetOptions,
    private readonly api: WidgetApi,
    private readonly config: WidgetConfig,
  ) {
    this.floating = options.mode === "floating";
    this.store = new SessionStore(`kb-assistant:${config.botId}`);
    this.state = this.store.load();

    const host = h("div", { "data-kb-assistant": config.botId });
    // Inline mode fills its target; the floating launcher positions itself.
    if (!this.floating) host.style.cssText = "display:block;height:100%";
    (options.target ?? document.body).appendChild(host);
    this.shadow = host.attachShadow({ mode: "open" });
    const theme = themeFrom(options.color ?? config.color);
    this.shadow.append(h("style", {}, widgetCss(theme, options.position)));

    this.wrap = h("div", { class: this.floating ? "floating" : "inline" });
    this.launcher = this.floating
      ? h(
          "button",
          {
            class: "launcher",
            type: "button",
            "aria-expanded": "false",
            "aria-controls": "kb-panel",
            "aria-label": `Open chat: ${this.botName}`,
          },
          h("span", { class: "launcher-chat", html: icons.chat }),
          h("span", { class: "launcher-close", html: icons.close }),
        )
      : null;

    this.body = h("div", { class: "body" });
    this.announcer = h("div", { class: "sr-only", "aria-live": "polite", "aria-atomic": "true" });
    this.panel = h(
      "section",
      {
        class: "panel",
        id: "kb-panel",
        role: this.floating ? "dialog" : "region",
        "aria-labelledby": "kb-title",
        hidden: this.floating,
      },
      this.header(),
      config.demo
        ? h(
            "p",
            { class: "demo-banner" },
            h("strong", {}, "Demo mode: "),
            "answers are quoted from the help centre without an AI model.",
          )
        : null,
      this.body,
      this.announcer,
    );

    if (this.launcher) this.wrap.append(this.launcher);
    this.wrap.append(this.panel);
    this.shadow.append(this.wrap);

    this.launcher?.addEventListener("click", () => (this.isOpen ? this.close() : this.open()));
    this.panel.addEventListener("keydown", (e) => this.onPanelKey(e));
    this.mobileQuery.addEventListener("change", () => this.syncModal());
    this.showChat();
    if (!this.floating || options.openOnLoad) this.open(false);
  }

  private get botName(): string {
    return this.options.title ?? this.config.name;
  }

  private get isOpen(): boolean {
    return !this.panel.hidden;
  }

  private header(): HTMLElement {
    const button = (action: string, label: string, icon: string, onClick: () => void) => {
      const b = h("button", { class: "icon-btn", type: "button", "aria-label": label, title: label, "data-action": action, html: icon });
      b.addEventListener("click", onClick);
      return b;
    };
    return h(
      "header",
      { class: "header" },
      h("div", { class: "avatar", html: icons.bot }),
      h(
        "div",
        { class: "titles" },
        h("h2", { class: "title", id: "kb-title" }, this.botName),
        h("p", { class: "subtitle" }, "Answers from the help centre"),
      ),
      button("handoff", "Talk to a person", icons.person, () => this.showHandoff()),
      button("reset", "Start a new conversation", icons.refresh, () => this.reset()),
      this.floating ? button("close", "Close chat", icons.close, () => this.close()) : null,
    );
  }

  open(focus = true): void {
    this.panel.hidden = false;
    this.wrap.classList.add("open");
    this.launcher?.setAttribute("aria-expanded", "true");
    this.launcher?.setAttribute("aria-label", `Close chat: ${this.botName}`);
    this.syncModal();
    this.scrollToEnd();
    if (focus) (this.input ?? this.panel).focus();
  }

  close(): void {
    if (!this.floating) return;
    this.panel.hidden = true;
    this.wrap.classList.remove("open");
    this.launcher?.setAttribute("aria-expanded", "false");
    this.launcher?.setAttribute("aria-label", `Open chat: ${this.botName}`);
    this.syncModal();
    this.launcher?.focus();
  }

  /** Full-screen on phones behaves as a modal dialog: page scroll locked, focus kept inside. */
  private syncModal(): void {
    const modal = this.floating && this.isOpen && this.mobileQuery.matches;
    // aria-modal is only valid on the dialog role; the inline panel is a plain region.
    if (this.floating) this.panel.setAttribute("aria-modal", modal ? "true" : "false");
    if (modal && this.savedOverflow === null) {
      this.savedOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
    } else if (!modal && this.savedOverflow !== null) {
      document.documentElement.style.overflow = this.savedOverflow;
      this.savedOverflow = null;
    }
  }

  private onPanelKey(e: KeyboardEvent): void {
    if (e.key === "Escape" && this.floating) {
      e.preventDefault();
      this.close();
      return;
    }
    if (e.key !== "Tab" || this.panel.getAttribute("aria-modal") !== "true") return;
    const items = [...this.panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    const first = items[0];
    const last = items[items.length - 1];
    const active = this.shadow.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first?.focus();
    }
  }

  // ---------- chat view ----------

  private showChat(focus = false): void {
    this.log = h("div", { class: "log", role: "log", "aria-label": "Conversation", tabindex: "0" });
    this.input = h("textarea", {
      id: "kb-input",
      rows: "1",
      maxlength: String(this.config.maxMessageChars),
      placeholder: "Ask a question…",
      autocomplete: "off",
    });
    this.sendButton = h("button", { class: "send", type: "submit", "aria-label": "Send message", html: icons.send });
    this.counter = h("span", { class: "counter", "aria-live": "polite" });
    const form = h(
      "form",
      { class: "composer" },
      h("label", { class: "sr-only", for: "kb-input" }, `Ask ${this.botName} a question`),
      h("div", { class: "composer-row" }, this.input, this.sendButton),
      h("div", { class: "composer-foot" }, h("span", {}, "Answers come from the help centre. Check the linked sources."), this.counter),
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.send(this.input.value);
    });
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void this.send(this.input.value);
      }
    });
    this.input.addEventListener("input", () => this.onInput());

    this.body.replaceChildren(this.log, form);
    this.renderLog();
    this.setBusy(this.busy);
    if (focus) this.input.focus();
  }

  private onInput(): void {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(this.input.scrollHeight, 128)}px`;
    const used = this.input.value.length;
    const max = this.config.maxMessageChars;
    this.counter.textContent = used > max * 0.8 ? `${used} / ${max}` : "";
  }

  private renderLog(): void {
    this.log.replaceChildren();
    const greeting = h("div", { class: "msg bot" }, h("div", { class: "bubble" }, this.options.greeting ?? this.config.greeting));
    this.log.append(greeting);
    if (!this.state.messages.length && this.options.suggestions.length) {
      const list = h("div", { class: "suggestions", role: "group", "aria-label": "Suggested questions" });
      for (const s of this.options.suggestions) {
        const chip = h("button", { class: "chip-btn", type: "button" }, s);
        chip.addEventListener("click", () => void this.send(s));
        list.append(chip);
      }
      this.log.append(list);
    }
    this.state.messages.forEach((m) => this.log.append(this.messageElement(m)));
    if (this.streaming) this.log.append(this.streaming);
    this.scrollToEnd();
  }

  private messageElement(m: StoredMessage): HTMLElement {
    if (m.role === "user") return h("div", { class: "msg user" }, h("div", { class: "bubble" }, m.text));
    const bubble = h("div", { class: "bubble" });
    renderAnswer(bubble, m.text, m.sources ?? []);
    const el = h("div", { class: "msg bot", "data-message-id": m.messageId });
    el.append(bubble);
    this.decorateBotMessage(el, m);
    return el;
  }

  private decorateBotMessage(el: HTMLElement, m: StoredMessage): void {
    const cited = citedSources(m.text, m.sources ?? []);
    if (m.answered && cited.length) {
      const list = h("ol", { class: "sources", "aria-label": "Sources" });
      for (const s of cited) list.append(this.sourceItem(s));
      el.append(h("div", { class: "sources-label", "aria-hidden": "true" }, "Sources"), list);
    }
    if (m.answered && m.messageId) {
      el.append(this.feedbackRow(m));
    } else if (m.answered === false || m.error) {
      const cta = h("button", { class: "chip-btn primary", type: "button" }, h("span", { html: icons.person }), "Talk to a person");
      cta.addEventListener("click", () => this.showHandoff());
      el.append(h("div", { class: "meta-row" }, cta));
    }
  }

  private sourceItem(s: Source): HTMLElement {
    return h(
      "li",
      {},
      h(
        "a",
        { href: s.url, target: "_blank", rel: "noopener" },
        h("span", { class: "src-n" }, `${s.n}.`),
        h("span", {}, h("span", { class: "src-title" }, s.title), s.section !== s.title ? h("span", { class: "src-section" }, ` › ${s.section}`) : null),
        h("span", { class: "sr-only" }, " (opens in a new tab)"),
      ),
    );
  }

  private feedbackRow(m: StoredMessage): HTMLElement {
    const row = h("div", { class: "meta-row", role: "group", "aria-label": "Was this answer helpful?" });
    const label = h("span", { class: "feedback-label", "aria-hidden": "true" }, "Helpful?");
    const make = (value: "up" | "down", text: string, icon: string) => {
      const b = h("button", {
        class: "chip-btn",
        type: "button",
        "aria-pressed": m.feedback === value ? "true" : "false",
        "aria-label": text,
        "data-feedback": value,
        html: icon,
      });
      b.addEventListener("click", () => void this.sendFeedback(m, m.feedback === value ? "none" : value, row));
      return b;
    };
    row.append(label, make("up", "Yes, this helped", icons.up), make("down", "No, this did not help", icons.down));
    return row;
  }

  private async sendFeedback(m: StoredMessage, value: "up" | "down" | "none", row: HTMLElement): Promise<void> {
    if (!m.messageId || !this.state.conversationId) return;
    const previous = m.feedback ?? "none";
    m.feedback = value;
    row.querySelectorAll<HTMLButtonElement>("[data-feedback]").forEach((b) => {
      b.setAttribute("aria-pressed", b.dataset.feedback === value ? "true" : "false");
    });
    this.store.save(this.state);
    try {
      await this.api.feedback(this.state.conversationId, m.messageId, value);
      if (value !== "none") this.announce("Thanks for the feedback.");
    } catch {
      m.feedback = previous;
      row.querySelectorAll<HTMLButtonElement>("[data-feedback]").forEach((b) => {
        b.setAttribute("aria-pressed", b.dataset.feedback === previous ? "true" : "false");
      });
      this.store.save(this.state);
    }
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    if (this.sendButton) this.sendButton.disabled = busy;
    this.log?.setAttribute("aria-busy", busy ? "true" : "false");
  }

  private scrollToEnd(): void {
    if (this.log) this.log.scrollTop = this.log.scrollHeight;
  }

  private announce(text: string): void {
    this.announcer.textContent = "";
    window.setTimeout(() => (this.announcer.textContent = text), 30);
  }

  async send(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text || this.busy) return;
    if (text.length > this.config.maxMessageChars) {
      this.counter.textContent = `Please keep it under ${this.config.maxMessageChars} characters.`;
      return;
    }
    this.input.value = "";
    this.onInput();
    this.log.querySelector(".suggestions")?.remove();

    const user: StoredMessage = { role: "user", text };
    this.state.messages.push(user);
    this.log.append(this.messageElement(user));

    const bot: StoredMessage = { role: "bot", text: "", sources: [] };
    const bubble = h("div", { class: "bubble" }, h("span", { class: "typing", role: "status", "aria-label": "Assistant is typing" }, h("span"), h("span"), h("span")));
    const el = h("div", { class: "msg bot" }, bubble);
    this.log.append(el);
    this.streaming = el;
    this.scrollToEnd();
    this.setBusy(true);
    this.abort = new AbortController();
    const generation = this.generation;

    try {
      for await (const event of this.api.chat(text, this.state.conversationId, this.abort.signal)) {
        if (event.type === "meta") {
          this.state.conversationId = event.conversationId;
          bot.messageId = event.messageId;
          bot.sources = event.sources;
          el.dataset.messageId = event.messageId;
        } else if (event.type === "delta") {
          bot.text += event.text;
          renderAnswer(bubble, bot.text, bot.sources ?? []);
          this.scrollToEnd();
        } else if (event.type === "done") {
          bot.text = event.text;
          bot.answered = event.answered ?? undefined;
        } else if (event.type === "error") {
          bot.text = event.message;
          bot.error = true;
          bot.answered = false;
        }
      }
      if (!bot.text) throw new Error("empty response");
    } catch (error) {
      bot.error = true;
      bot.answered = false;
      bot.text =
        error instanceof ApiError
          ? error.message
          : "Sorry, the connection was interrupted. Please try again, or leave your email for a person to follow up.";
    } finally {
      this.abort = null;
      if (this.streaming === el) this.streaming = null;
    }

    if (generation !== this.generation) {
      this.setBusy(false);
      return;
    }
    this.state.messages.push(bot);
    this.store.save(this.state);
    // While the handoff view is open the log is not on screen; it is rebuilt from state on return.
    if (el.isConnected) el.replaceWith(this.messageElement(bot));
    this.setBusy(false);
    this.scrollToEnd();
    this.announce(`${this.botName}: ${bot.text.replace(/\[\d+\]/g, "").slice(0, 300)}`);
    if (this.isOpen && !this.mobileQuery.matches) this.input.focus();
  }

  private reset(): void {
    this.generation++;
    this.abort?.abort();
    this.streaming = null;
    this.state.conversationId = null;
    this.state.messages = [];
    this.store.clear();
    this.showChat(true);
    this.announce("Started a new conversation.");
  }

  // ---------- handoff view ----------

  private showHandoff(): void {
    const lastQuestion = [...this.state.messages].reverse().find((m) => m.role === "user")?.text ?? "";
    const back = h("button", { class: "btn", type: "button" }, "Back to chat");
    back.addEventListener("click", () => this.showChat(true));

    const field = (id: string, label: string, control: HTMLInputElement | HTMLTextAreaElement, hint?: string) => {
      const error = h("p", { class: "error-text", id: `${id}-error`, hidden: true });
      control.id = id;
      control.setAttribute("aria-describedby", `${id}-error${hint ? ` ${id}-hint` : ""}`);
      return {
        wrap: h(
          "div",
          { class: "field" },
          h("label", { for: id }, label),
          control,
          hint ? h("p", { class: "notice", id: `${id}-hint` }, hint) : null,
          error,
        ),
        error,
        control,
      };
    };

    const email = field(
      "kb-email",
      "Your email (required)",
      h("input", { type: "email", name: "email", autocomplete: "email", required: true, maxlength: "200" }),
      this.config.publicDemo
        ? "Public demo: the address is masked before it is saved, and nobody will write to you."
        : "We only use it to reply to this question.",
    );
    const name = field("kb-name", "Name (optional)", h("input", { type: "text", name: "name", autocomplete: "name", maxlength: "120" }));
    const questionInput = h("textarea", { name: "question", required: true, maxlength: "2000" });
    questionInput.value = lastQuestion;
    const question = field("kb-question", "Your question (required)", questionInput);
    const formError = h("p", { class: "error-text", role: "alert" });
    const submit = h("button", { class: "btn primary", type: "submit" }, "Send to support");

    const form = h(
      "form",
      { class: "form", novalidate: true, "aria-labelledby": "kb-handoff-title" },
      h("h3", { id: "kb-handoff-title" }, "Talk to a person"),
      h("p", {}, `Leave your email and question. Someone from the ${this.config.companyName} team will reply by email. The conversation so far is attached to your request.`),
      email.wrap,
      name.wrap,
      question.wrap,
      formError,
      h("div", { class: "form-actions" }, submit, back),
    );

    const setError = (f: { error: HTMLElement; control: HTMLElement }, message: string | null) => {
      f.error.hidden = !message;
      f.error.textContent = message ?? "";
      f.control.setAttribute("aria-invalid", message ? "true" : "false");
    };

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const emailValue = (email.control as HTMLInputElement).value.trim();
      const questionValue = question.control.value.trim();
      const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue);
      setError(email, emailOk ? null : "Enter an email address like name@example.com.");
      setError(question, questionValue.length >= 3 ? null : "Tell us a little about your question.");
      if (!emailOk) return email.control.focus();
      if (questionValue.length < 3) return question.control.focus();

      submit.disabled = true;
      submit.textContent = "Sending…";
      formError.textContent = "";
      try {
        const ticket = await this.api.handoff({
          conversationId: this.state.conversationId,
          email: emailValue,
          name: (name.control as HTMLInputElement).value.trim(),
          question: questionValue,
        });
        this.state.messages.push({
          role: "bot",
          text: this.config.publicDemo
            ? `Your question is in the demo inbox as ticket ${ticket.ref}. On a live site the support team would now reply by email.`
            : `I've passed your question to our support team (ticket ${ticket.ref}). They will reply to ${emailValue}.`,
        });
        this.store.save(this.state);
        this.showHandoffSuccess(ticket.ref, emailValue);
      } catch (error) {
        formError.textContent = error instanceof ApiError ? error.message : "Could not send your request. Please try again.";
        submit.disabled = false;
        submit.textContent = "Send to support";
      }
    });

    this.body.replaceChildren(form);
    (email.control as HTMLInputElement).focus();
  }

  private showHandoffSuccess(ref: string, email: string): void {
    const back = h("button", { class: "btn primary", type: "button" }, "Back to chat");
    back.addEventListener("click", () => this.showChat(true));
    const view = h(
      "div",
      { class: "form success", role: "status" },
      h("div", { class: "success-icon", html: icons.check }),
      h("h3", { tabindex: "-1", id: "kb-success-title" }, "Request sent"),
      h("p", {}, "Your ticket number is ", h("span", { class: "ticket-ref" }, ref), "."),
      h("p", {}, this.config.publicDemo ? "This is a demo, so nobody will write back. The ticket is in the admin inbox." : `We'll reply to ${email}.`),
      back,
    );
    this.body.replaceChildren(view);
    view.querySelector<HTMLElement>("#kb-success-title")?.focus();
  }
}
