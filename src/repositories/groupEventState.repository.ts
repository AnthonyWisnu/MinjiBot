import { Prisma } from "@prisma/client";

import { prisma } from "./prismaClient";

const eventStateObject = Prisma.sql`
  CASE WHEN jsonb_typeof("groupEventState") = 'object'
       THEN "groupEventState" ELSE '{}'::jsonb END
`;

export async function updateStoredGroupEventSection(
  groupJid: string,
  sectionKey: string,
  value: Prisma.InputJsonValue | null,
): Promise<boolean> {
  const patch =
    value === null
      ? Prisma.sql`${eventStateObject} - ${sectionKey}::text`
      : Prisma.sql`${eventStateObject} || jsonb_build_object(${sectionKey}::text, ${JSON.stringify(value)}::jsonb)`;
  const updated = await prisma.$executeRaw(Prisma.sql`
    UPDATE "TenantGroup"
    SET "groupEventState" = ${patch}, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "groupJid" = ${groupJid}
  `);
  return updated === 1;
}
