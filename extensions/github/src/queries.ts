/**
 * The GraphQL documents the extension declares. Documents are constants or
 * built from counts only; every value (ids, dates, search text) is a
 * variable. No document names a file, a tree, a blob, a diff or a patch, and a
 * test parses them to hold that: GitHub's "Contents: read" would allow it.
 */
import type { CapabilityQuery } from "@cadence-day/extensions-sdk";

export const GITHUB_HOST = "api.github.com";
export const GRAPHQL_PATH = "/graphql";

/** Repositories read, most recently pushed first, each with this many branch tips. */
export const REPOS = 100;
export const SOME_REFS = 5;
/** The first of them also say how much was committed since, and the very first bring 200 tips. */
export const COUNTED_REPOS = 30;
export const TOP_REPOS = 8;
/** GitHub's own page limit. */
export const PAGE = 100;
/** Pull requests per page with up to `NEAR_COMMITS` commits each, sized for 512 KB. */
export const NEAR = 40;
export const NEAR_COMMITS = 50;
export const LATER_COMMITS = 20;
export const REVIEWS = 30;
/** Merged pull requests are listed in slices that start this many days after the fragment did. */
export const MERGED_DAYS = [0, 1, 3, 9, 27] as const;

const AFFILIATED = "affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }";
const HEADS = 'refPrefix: "refs/heads/"';
const REPO = "fragment Repo on Repository { id name isPrivate isFork owner { login } }";
/** Id, when it was written (author date) and when it was committed. Short names: there can be thousands in one answer. */
const COMMIT = "fragment C on Commit { oid a: authoredDate c: committedDate }";

/**
 * Round one: the viewer, the repositories by last push, the tips of their
 * branches, how much was committed since, and how many pull requests there
 * are to read. The heads of merged pull requests come too, so that a branch
 * whose pull request will be read is not walked as well.
 */
export const START_QUERY = `query Start($since: GitTimestamp!, $near: String!, $reviewed: String!, $later: String!, ${MERGED_DAYS.map((_, i) => `$m${i}: String!`).join(", ")}) {
  viewer {
    id
    login
    repositories(first: ${REPOS}, ${AFFILIATED}) { pageInfo { hasNextPage } nodes {
      ...Repo pushedAt
      defaultBranchRef { target { ...Tip } }
      refs(${HEADS}, first: ${SOME_REFS}) { totalCount pageInfo { endCursor } nodes { target { ...Tip } } }
    } }
    counted: repositories(first: ${COUNTED_REPOS}, ${AFFILIATED}) { nodes {
      id
      defaultBranchRef { target { ... on Commit { history(first: 1, since: $since) { totalCount } } } }
    } }
    top: repositories(first: ${TOP_REPOS}, ${AFFILIATED}) { nodes {
      id
      refs(${HEADS}, first: ${PAGE}) { pageInfo { endCursor } nodes { target { ...Tip } } }
      tail: refs(${HEADS}, last: ${PAGE}) { pageInfo { startCursor } nodes { target { ...Tip } } }
    } }
  }
  near: search(type: ISSUE, query: $near, first: ${NEAR}) { issueCount pageInfo { endCursor } }
  reviewed: search(type: ISSUE, query: $reviewed, first: ${NEAR}) { issueCount pageInfo { endCursor } }
  later: search(type: ISSUE, query: $later, first: 1) { issueCount }
${MERGED_DAYS.map((_, i) => `  m${i}: search(type: ISSUE, query: $m${i}, first: ${PAGE}) { nodes { ... on PullRequest { headRefOid } } }`).join("\n")}
}
${REPO}
fragment Tip on GitObject { id oid ... on Commit { committedDate } }`;

/** The viewer's commits in `slices` spans of commit date; the last has no end, because a rebase only moves that date later. */
const histories = (slices: number): string =>
  Array.from({ length: slices }, (_, i) =>
    `h${i}: history(first: ${PAGE}, author: { id: $me }, since: $t${i}${i + 1 < slices ? `, until: $t${i + 1}` : ""}) { totalCount nodes { ...C } }`).join(" ");

/** Round two: the viewer's commits reachable from up to 48 branch tips. */
export const commitsQuery = (slices: number): string =>
  `query Commits($me: ID!, $tips: [ID!]!, ${Array.from({ length: slices }, (_, i) => `$t${i}: GitTimestamp!`).join(", ")}) {
  tips: nodes(ids: $tips) { ... on Commit { id ${histories(slices)} } }
}
${COMMIT}`;

/** Up to 100 branches of a repository: after `cursor`, or (`back`) before it; null is the start, or the end. */
export interface RefsPage {
  repoId: string;
  count: number;
  cursor: string | null;
  back: boolean;
}
/** Round two: branches the first round did not list, with your commits on each. */
export const branchesQuery = (pages: readonly RefsPage[], commits: number): string =>
  `query Branches($me: ID!, $t0: GitTimestamp!, ${pages.map((_, i) => `$r${i}: ID!, $c${i}: String`).join(", ")}) {
${pages.map((p, i) => `  b${i}: node(id: $r${i}) { ... on Repository { refs(${HEADS}, ${p.back ? "last" : "first"}: ${p.count}, ${p.back ? "before" : "after"}: $c${i}) { nodes { target { ... on Commit { h0: history(first: ${commits}, author: { id: $me }, since: $t0) { totalCount nodes { ...C } } } } } } } }`).join("\n")}
}
${COMMIT}`;

const PULL_COMMITS = "pageInfo { hasNextPage } nodes { commit { ...C author { user { login } } } }";
/**
 * Round two: your pull requests open during the fragment and closed since
 * (with their commits: a squash merge or a deleted branch leaves them nowhere
 * else), those opened in it, and those you reviewed.
 */
export const PULLS_QUERY = `query Pulls($near: String!, $opened: String!, $reviewed: String!, $later: String!, $login: String!, $nearAfter: String, $reviewedAfter: String) {
  near: search(type: ISSUE, query: $near, first: ${NEAR}, after: $nearAfter) { issueCount nodes { ...Pull ... on PullRequest { mergeCommit { oid } commits(first: ${NEAR_COMMITS}) { ${PULL_COMMITS} } } } }
  opened: search(type: ISSUE, query: $opened, first: ${NEAR}) { issueCount nodes { ...Pull } }
  reviewed: search(type: ISSUE, query: $reviewed, first: ${NEAR}, after: $reviewedAfter) { issueCount nodes { ...Pull ... on PullRequest { reviews(first: ${REVIEWS}, author: $login) { pageInfo { hasNextPage } nodes { submittedAt } } } } }
  later: search(type: ISSUE, query: $later, first: 1) { issueCount }
}
fragment Pull on PullRequest { id number title url createdAt mergedAt repository { ...Repo } }
${REPO}
${COMMIT}`;

/** Round two: the commits of your pull requests opened after the fragment and closed since. */
export const laterQuery = (parts: number): string =>
  `query Later(${Array.from({ length: parts }, (_, i) => `$q${i}: String!`).join(", ")}) {
${Array.from({ length: parts }, (_, i) => `  q${i}: search(type: ISSUE, query: $q${i}, first: ${PAGE}) { nodes { ... on PullRequest { id repository { ...Repo } commits(first: ${LATER_COMMITS}) { ${PULL_COMMITS} } } } }`).join("\n")}
}
${REPO}
${COMMIT}`;

/** Round two, sheet only: the titles of the fragment's commits. Best effort: the counts never depend on it. */
export const TITLES_QUERY = `query Titles($me: ID!, $tips: [ID!]!, $since: GitTimestamp!, $until: GitTimestamp!, $near: String!) {
  tips: nodes(ids: $tips) { ... on Commit { history(first: 15, author: { id: $me }, since: $since, until: $until) { nodes { ...T } } } }
  near: search(type: ISSUE, query: $near, first: ${NEAR}) { nodes { ... on PullRequest { commits(first: ${NEAR_COMMITS}) { nodes { commit { ...T } } } } } }
}
fragment T on Commit { oid messageHeadline }`;

/** One POST to GitHub's GraphQL endpoint, the only request this extension declares. */
export const post = (key: string, query: string, variables: Record<string, unknown>): CapabilityQuery => ({
  capability: "network.fetch",
  key,
  params: { host: GITHUB_HOST, path: GRAPHQL_PATH, method: "POST", body: { query, variables } },
});
