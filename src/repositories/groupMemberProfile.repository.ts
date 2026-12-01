import { MemberProfileRankings } from "./member/memberProfileRankings.repository";

export { INITIAL_LIMIT_BALANCE, INITIAL_MONEY_BALANCE } from "./member/memberProfileStore.repository";

export class GroupMemberProfileRepository extends MemberProfileRankings {}

export const groupMemberProfileRepository = new GroupMemberProfileRepository();
