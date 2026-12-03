import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = "AP3008";
const LIMIT = 5;
const FETCH_COUNT = 50;

// Add any GitHub orgs or "owner/repo" entries you created that should be excluded.
const EXCLUDED_OWNERS = [];
const EXCLUDED_REPOS = [];

const START_MARKER = "<!-- RECENT_PRS:START -->";
const END_MARKER = "<!-- RECENT_PRS:END -->";

const STATUS_LABELS = {
  OPEN: "Open",
  MERGED: "Merged",
};

const SEARCH_PRS_QUERY = `
  query RecentOpenSourcePRs($searchQuery: String!, $first: Int!) {
    search(query: $searchQuery, type: ISSUE, first: $first) {
      nodes {
        ... on PullRequest {
          title
          number
          url
          state
          repository {
            name
            nameWithOwner
            url
            isPrivate
            owner {
              login
            }
          }
        }
      }
    }
  }
`;

function escapeTableCell(text) {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;");
}

function formatPrRow(pr) {
  const repoLink = `[${pr.repository.name}](${pr.repository.url})`;
  const prLink = `[PR #${pr.number}](${pr.url})`;
  const title = escapeTableCell(pr.title);
  const status = STATUS_LABELS[pr.state];
  return `| ${repoLink} | ${title} | ${status} | ${prLink} |`;
}

function isEligiblePr(pr, { username, excludedOwners, excludedRepos }) {
  if (!pr || !pr.repository || !pr.repository.owner?.login) {
    return false;
  }
  if (pr.repository.isPrivate) {
    return false;
  }
  if (!(pr.state in STATUS_LABELS)) {
    return false;
  }

  const owner = pr.repository.owner.login.toLowerCase();
  const repoFullName = pr.repository.nameWithOwner.toLowerCase();

  if (owner === username.toLowerCase()) {
    return false;
  }
  if (excludedOwners.has(owner) || excludedRepos.has(repoFullName)) {
    return false;
  }
  return true;
}

export function createGitHubPrSearcher({ token, fetchImpl = fetch }) {
  return async function searchPullRequests(username) {
    const searchQuery = `is:pr author:${username} is:public -user:${username} sort:created-desc`;
    const response = await fetchImpl("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": `${username}-readme-pr-updater`,
      },
      body: JSON.stringify({
        query: SEARCH_PRS_QUERY,
        variables: { searchQuery, first: FETCH_COUNT },
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `GitHub API request failed (${response.status} ${response.statusText}): ${body}`,
      );
    }

    const payload = await response.json();
    if (payload.errors?.length) {
      const messages = payload.errors.map((err) => err.message).join("; ");
      throw new Error(`GitHub GraphQL error: ${messages}`);
    }

    return payload.data?.search?.nodes ?? [];
  };
}

export async function syncReadmeWithRecentPrs({
  readme,
  username,
  searchPullRequests,
  limit = LIMIT,
  excludedOwners = EXCLUDED_OWNERS,
  excludedRepos = EXCLUDED_REPOS,
}) {
  const startIndex = readme.indexOf(START_MARKER);
  const endIndex = readme.indexOf(END_MARKER);
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    throw new Error(
      `README is missing valid ${START_MARKER} ... ${END_MARKER} markers.`,
    );
  }

  const prs = await searchPullRequests(username);
  const filterOptions = {
    username,
    excludedOwners: new Set(excludedOwners.map((owner) => owner.toLowerCase())),
    excludedRepos: new Set(excludedRepos.map((repo) => repo.toLowerCase())),
  };
  const rows = prs
    .filter((pr) => isEligiblePr(pr, filterOptions))
    .slice(0, limit)
    .map(formatPrRow);

  const rendered =
    rows.length > 0
      ? [
          "| Project | Contribution | Status | Pull Request |",
          "| :--- | :--- | :--- | :--- |",
          ...rows,
        ].join("\n")
      : "_No recent open source pull requests found yet._";

  const before = readme.slice(0, startIndex + START_MARKER.length);
  const after = readme.slice(endIndex);

  return `${before}\n\n${rendered}\n\n${after}`;
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error("GITHUB_TOKEN environment variable is required.");
  }

  const readmePath = fileURLToPath(new URL("../../README.md", import.meta.url));
  const currentReadme = await readFile(readmePath, "utf8");
  const updatedReadme = await syncReadmeWithRecentPrs({
    readme: currentReadme,
    username: USERNAME,
    searchPullRequests: createGitHubPrSearcher({ token }),
  });

  if (updatedReadme !== currentReadme) {
    await writeFile(readmePath, updatedReadme, "utf8");
    console.log("Updated README.md with recent open source PRs.");
  } else {
    console.log("README.md is already up to date.");
  }
}

const isEntryPoint =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  await main();
}
