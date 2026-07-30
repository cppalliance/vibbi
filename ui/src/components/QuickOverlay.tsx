// Host that renders whichever quick-open overlay is active. It reads the single
// `activeQuickRequest` signal and dispatches to QuickPick or QuickInput, wiring
// their accept/cancel back through the service so callers stay decoupled from
// the UI. Mounted once, near the shell root.
import { Match, Switch } from "solid-js";

import {
  activeQuickRequest,
  closeQuickOpen,
  type QuickConfirmRequest,
  type QuickInputRequest,
  type QuickPickItem,
  type QuickPickRequest,
} from "../services/quickOpen";
import { QuickConfirm } from "./QuickConfirm";
import { QuickInput } from "./QuickInput";
import { QuickPick } from "./QuickPick";

export function QuickOverlay() {
  const request = activeQuickRequest;

  return (
    <Switch>
      <Match when={request()?.kind === "pick"}>
        {(() => {
          const pick = request() as QuickPickRequest<QuickPickItem>;
          return (
            <QuickPick
              items={pick.items}
              placeholder={pick.placeholder}
              filter={pick.filter}
              onAccept={(item) => {
                closeQuickOpen();
                pick.onAccept(item);
              }}
              onCancel={closeQuickOpen}
            />
          );
        })()}
      </Match>
      <Match when={request()?.kind === "input"}>
        {(() => {
          const input = request() as QuickInputRequest;
          return (
            <QuickInput
              placeholder={input.placeholder}
              prompt={input.prompt}
              initialValue={input.initialValue}
              onAccept={(value) => {
                closeQuickOpen();
                input.resolve(value);
              }}
              onCancel={() => {
                closeQuickOpen();
                input.resolve(undefined);
              }}
            />
          );
        })()}
      </Match>
      <Match when={request()?.kind === "confirm"}>
        {(() => {
          const confirm = request() as QuickConfirmRequest;
          return (
            <QuickConfirm
              message={confirm.message}
              detail={confirm.detail}
              confirmLabel={confirm.confirmLabel}
              cancelLabel={confirm.cancelLabel}
              danger={confirm.danger}
              onConfirm={() => {
                closeQuickOpen();
                confirm.resolve(true);
              }}
              onCancel={() => {
                closeQuickOpen();
                confirm.resolve(false);
              }}
            />
          );
        })()}
      </Match>
    </Switch>
  );
}
