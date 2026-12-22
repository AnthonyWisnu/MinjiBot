import type { CommandDefinition } from "../../types/command";
import { superOwnerBroadcastCommands } from "./superOwner/superOwnerBroadcast.command";
import { tenantLifecycleCommands } from "./superOwner/tenantLifecycle.command";
import { tenantModerationCommands } from "./superOwner/tenantModeration.command";

export const superOwnerTenantCommands: CommandDefinition[] = [
  ...tenantLifecycleCommands,
  ...tenantModerationCommands,
  ...superOwnerBroadcastCommands,
];
