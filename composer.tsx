// Focus's look for Roam's own composer. Roam keeps the field, the draft, the
// uploads, the model picker and Send. This only says where the parts stand.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
  type ComposerButtonProps,
  type ComposerFooterViewProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBlockedSend, useGate } from "./gate.tsx";
import { useIconReplaced } from "./place-row.ts";
import s from "./composer.module.css";

type Slot = {
  readonly host: HTMLElement | null;
  readonly setHost: (host: HTMLElement | null) => void;
};
/** Only inside Focus. Other Roam pages keep the pickers in their footer. */
const ModelSlot = createContext<Slot | undefined>(undefined);

export function FocusComposer({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const slot = useMemo(() => ({ host, setHost }), [host]);
  return (
    <ModelSlot value={slot}>
      <div className={s.composer} data-panes-composer="">
        {children}
      </div>
    </ModelSlot>
  );
}

/**
 * Beside Send: what blocks it during a move, and the place for the model. One
 * part for both, because a phone folds a third one away. On a phone the text
 * needs the model's room.
 */
export function BesideSend({ where, focus }: ComposerButtonProps) {
  const slot = useContext(ModelSlot);
  const narrow = useNarrowViewport();
  return (
    <>
      {where.session !== undefined && (
        <Gate
          session={where.session}
          conversation={where.conversation}
          focus={focus}
        />
      )}
      {slot && !narrow && (
        <span ref={slot.setHost} className={s.model} data-panes-model="" />
      )}
    </>
  );
}
function Gate({
  session,
  conversation,
  focus,
}: {
  session: SessionId;
  conversation: ConversationKey | undefined;
  focus: () => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useBlockedSend(ref, useGate(session, conversation).blocked, focus);
  return <span hidden ref={ref} />;
}

/**
 * Roam's footer row without its computer icon, once the labelled machine and
 * folder stand in the same row. In Focus the model moves into the field.
 */
export function ComposerFooter(props: ComposerFooterViewProps) {
  const { BuiltIn, pickers, location } = props;
  const slot = useContext(ModelSlot);
  const mark = useRef<HTMLSpanElement>(null);
  const replaced = useIconReplaced(mark);
  const host = slot?.host;
  return (
    <>
      <span hidden ref={mark} />
      <BuiltIn
        {...props}
        pickers={host ? null : pickers}
        location={replaced ? null : location}
      />
      {host && createPortal(pickers, host)}
    </>
  );
}
