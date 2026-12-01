import { MenuUtilitySections } from "./menuUtilitySections";
import type { TenantGroup } from "@prisma/client";
import type { MenuSection } from "../menu.types";
import { formatNullableText } from "../../../utils/format";
import { MENU_LEGEND } from "../menu.constants";

export class MenuLayout extends MenuUtilitySections {

  protected renderCategoryPage(
    title: string,
    groupHeader: string,
    sections: MenuSection[],
    footer: string,
  ): string {
    const total = countSectionItems(sections);
    return this.renderNumberedSections(
      [title, groupHeader, `Total: ${String(total)} Fitur`, MENU_LEGEND],
      sections,
      [footer],
    );
  }

  protected renderNumberedSections(
    headerLines: readonly string[],
    sections: readonly MenuSection[],
    footerLines: readonly string[] = [],
  ): string {
    const out: string[] = [...headerLines];
    let counter = 1;

    for (const section of sections) {
      out.push("", section.title);
      if (section.items.length === 0) {
        out.push("_Fitur kategori ini sedang nonaktif di grup ini._");
        continue;
      }
      for (const item of section.items) {
        out.push(`${String(counter)}. ${item}`);
        counter += 1;
      }
    }

    if (footerLines.length > 0) {
      out.push("", ...footerLines);
    }

    return out.join("\n");
  }

  protected formatGroupName(tenantGroup: TenantGroup | undefined): string {
    if (!tenantGroup) return "Grup Umum";
    return formatNullableText(tenantGroup.name);
  }
}

export function countSectionItems(sections: readonly MenuSection[]): number {
  let total = 0;
  for (const s of sections) {
    total += s.items.length;
  }
  return total;
}
