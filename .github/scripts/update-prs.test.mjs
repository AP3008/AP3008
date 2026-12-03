import test from "node:test";
import assert from "node:assert/strict";
import {
  createGitHubPrSearcher,
  syncReadmeWithRecentPrs,
} from "./update-prs.mjs";

const SAMPLE_README = `<h3 align="center"><strong>Notable Open Source Contributions</strong></h3>

<h3 align="center"><strong>Recent Open Source PRs</strong></h3>

<div align="center">

<!-- RECENT_PRS:START -->
old content
<!-- RECENT_PRS:END -->

</div>

<p align="center">Footer</p>
`;

test("renders open and merged PRs between markers while preserving surrounding README", async () => {
  const result = await syncReadmeWithRecentPrs({
    readme: SAMPLE_README,
    username: "AP3008",
    searchPullRequests: async () => [
      {
        title: "Fix input method submission in topic field",
        number: 590,
        url: "https://github.com/shuxiachai/academic-commercialization-agent/pull/590",
        state: "MERGED",
        repository: {
          name: "academic-commercialization-agent",
          nameWithOwner: "shuxiachai/academic-commercialization-agent",
          url: "https://github.com/shuxiachai/academic-commercialization-agent",
          isPrivate: false,
          owner: { login: "shuxiachai" },
        },
      },
      {
        title: "Add keyboard shortcut for sidebar toggle",
        number: 42,
        url: "https://github.com/octocat/cool-project/pull/42",
        state: "OPEN",
        repository: {
          name: "cool-project",
          nameWithOwner: "octocat/cool-project",
          url: "https://github.com/octocat/cool-project",
          isPrivate: false,
          owner: { login: "octocat" },
        },
      },
    ],
  });

  const expected = `<h3 align="center"><strong>Notable Open Source Contributions</strong></h3>

<h3 align="center"><strong>Recent Open Source PRs</strong></h3>

<div align="center">

<!-- RECENT_PRS:START -->

| Project | Contribution | Status | Pull Request |
| :--- | :--- | :--- | :--- |
| [academic-commercialization-agent](https://github.com/shuxiachai/academic-commercialization-agent) | Fix input method submission in topic field | Merged | [PR #590](https://github.com/shuxiachai/academic-commercialization-agent/pull/590) |
| [cool-project](https://github.com/octocat/cool-project) | Add keyboard shortcut for sidebar toggle | Open | [PR #42](https://github.com/octocat/cool-project/pull/42) |

<!-- RECENT_PRS:END -->

</div>

<p align="center">Footer</p>
`;

  assert.equal(result, expected);
});

function makePr(overrides = {}) {
  const owner = overrides.owner ?? "external-org";
  const repo = overrides.repo ?? "project";
  const number = overrides.number ?? 1;
  return {
    title: overrides.title ?? "Improve docs",
    number,
    url: `https://github.com/${owner}/${repo}/pull/${number}`,
    state: overrides.state ?? "MERGED",
    repository: {
      name: repo,
      nameWithOwner: `${owner}/${repo}`,
      url: `https://github.com/${owner}/${repo}`,
      isPrivate: overrides.isPrivate ?? false,
      owner: { login: owner },
    },
  };
}

test("excludes private repos, own repos, closed-unmerged PRs, and excluded owners/repos", async () => {
  const result = await syncReadmeWithRecentPrs({
    readme: SAMPLE_README,
    username: "AP3008",
    excludedOwners: ["my-hackathon-org"],
    excludedRepos: ["some-org/private-ish-project"],
    searchPullRequests: async () => [
      makePr({ owner: "ap3008", repo: "my-own-repo", number: 1, title: "Own repo" }),
      makePr({ owner: "other", repo: "secret-repo", number: 2, isPrivate: true, title: "Private repo" }),
      makePr({ owner: "other", repo: "closed-repo", number: 3, state: "CLOSED", title: "Closed unmerged" }),
      makePr({ owner: "My-Hackathon-Org", repo: "app", number: 4, title: "Excluded org" }),
      makePr({ owner: "some-org", repo: "private-ish-project", number: 5, title: "Excluded repo" }),
      null,
      makePr({ owner: "oss-org", repo: "valid-repo", number: 6, state: "OPEN", title: "Valid contribution" }),
    ],
  });

  assert.match(
    result,
    /<!-- RECENT_PRS:START -->\n\n\| Project \| Contribution \| Status \| Pull Request \|\n\| :--- \| :--- \| :--- \| :--- \|\n\| \[valid-repo\]\(https:\/\/github\.com\/oss-org\/valid-repo\) \| Valid contribution \| Open \| \[PR #6\]\(https:\/\/github\.com\/oss-org\/valid-repo\/pull\/6\) \|\n\n<!-- RECENT_PRS:END -->/,
  );
});

test("caps the table at the 5 most recent qualifying PRs", async () => {
  const result = await syncReadmeWithRecentPrs({
    readme: SAMPLE_README,
    username: "AP3008",
    searchPullRequests: async () => [
      makePr({ repo: "repo-1", number: 1, title: "PR 1" }),
      makePr({ repo: "repo-2", number: 2, title: "PR 2" }),
      makePr({ repo: "repo-3", number: 3, title: "PR 3" }),
      makePr({ repo: "repo-4", number: 4, title: "PR 4" }),
      makePr({ repo: "repo-5", number: 5, title: "PR 5" }),
      makePr({ repo: "repo-6", number: 6, title: "PR 6" }),
    ],
  });

  assert.match(result, /PR #5/);
  assert.doesNotMatch(result, /PR #6/);
});

test("escapes pipes and collapses newlines in PR titles", async () => {
  const result = await syncReadmeWithRecentPrs({
    readme: SAMPLE_README,
    username: "AP3008",
    searchPullRequests: async () => [
      makePr({
        repo: "parser",
        number: 12,
        title: "  feat: support A | B\r\nand   C  ",
      }),
    ],
  });

  assert.match(
    result,
    /\| \[parser\]\(https:\/\/github\.com\/external-org\/parser\) \| feat: support A \\\| B and C \| Merged \| \[PR #12\]\(https:\/\/github\.com\/external-org\/parser\/pull\/12\) \|/,
  );
});

test("renders a fallback message when no qualifying PRs are found", async () => {
  const result = await syncReadmeWithRecentPrs({
    readme: SAMPLE_README,
    username: "AP3008",
    searchPullRequests: async () => [],
  });

  assert.match(
    result,
    /<!-- RECENT_PRS:START -->\n\n_No recent open source pull requests found yet\._\n\n<!-- RECENT_PRS:END -->/,
  );
});

test("throws an error if README markers are missing or out of order", async () => {
  await assert.rejects(
    syncReadmeWithRecentPrs({
      readme: "# Missing markers",
      username: "AP3008",
      searchPullRequests: async () => [],
    }),
    /RECENT_PRS:START.*RECENT_PRS:END/,
  );

  await assert.rejects(
    syncReadmeWithRecentPrs({
      readme: "<!-- RECENT_PRS:END -->\n<!-- RECENT_PRS:START -->",
      username: "AP3008",
      searchPullRequests: async () => [],
    }),
    /RECENT_PRS:START.*RECENT_PRS:END/,
  );
});

test("createGitHubPrSearcher queries GitHub GraphQL API and returns PR nodes", async () => {
  let capturedRequest;
  const mockFetch = async (url, options) => {
    capturedRequest = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      json: async () => ({
        data: {
          search: {
            nodes: [makePr({ repo: "oss-lib", number: 7, title: "Fix bug" })],
          },
        },
      }),
    };
  };

  const search = createGitHubPrSearcher({
    token: "test-token",
    fetchImpl: mockFetch,
  });
  const nodes = await search("AP3008");

  assert.equal(capturedRequest.url, "https://api.github.com/graphql");
  assert.equal(capturedRequest.options.method, "POST");
  assert.equal(capturedRequest.options.headers.Authorization, "Bearer test-token");
  assert.equal(
    capturedRequest.body.variables.searchQuery,
    "is:pr author:AP3008 is:public -user:AP3008 sort:created-desc",
  );
  assert.equal(capturedRequest.body.variables.first, 50);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].number, 7);
});

test("createGitHubPrSearcher throws on HTTP or GraphQL errors", async () => {
  const httpErrorSearch = createGitHubPrSearcher({
    token: "test-token",
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      text: async () => "Bad credentials",
    }),
  });
  await assert.rejects(httpErrorSearch("AP3008"), /401 Unauthorized/);

  const graphqlErrorSearch = createGitHubPrSearcher({
    token: "test-token",
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        errors: [{ message: "API rate limit exceeded" }],
      }),
    }),
  });
  await assert.rejects(
    graphqlErrorSearch("AP3008"),
    /API rate limit exceeded/,
  );
});
