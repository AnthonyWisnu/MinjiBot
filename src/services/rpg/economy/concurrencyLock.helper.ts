import { lockMemberRows } from "../../../repositories/economyLocks.repository";
import { normalizeUserJid } from "../../../utils/jid";

export function lockMemberProfilesInTx(
  tx: object,
  groupJid: string,
  ...userJids: string[]
): Promise<void> {
  const candidates = userJids.flatMap((jid) => [jid, normalizeUserJid(jid)]).filter(Boolean);
  return lockMemberRows(tx, groupJid, [...new Set(candidates)]);
}
