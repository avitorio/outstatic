import { act, renderHook } from '@testing-library/react'
import { createCommitApi } from '../create-commit-api'
import { useRebuildMetadata } from './use-rebuild-metadata'

const mockGqlRequest = jest.fn()
const mockRefetchCollections = jest.fn()

jest.mock('sonner', () => ({
  toast: {
    dismiss: jest.fn(),
    loading: jest.fn(),
    promise: jest.fn((promise: Promise<unknown>) => promise)
  }
}))

jest.mock('../create-commit-api', () => ({
  createCommitApi: jest.fn()
}))

jest.mock('./use-create-commit', () => ({
  useCreateCommit: () => ({ mutateAsync: jest.fn() })
}))

jest.mock('./use-demo-write-guard', () => ({
  useDemoWriteGuard: () => () => false
}))

jest.mock('./use-get-all-collections-files', () => ({
  useGetAllCollectionsFiles: () => ({ refetch: mockRefetchCollections })
}))

jest.mock('./use-get-files', () => ({
  useGetFiles: () => ({ refetch: jest.fn() })
}))

jest.mock('./use-get-metadata', () => ({
  useGetMetadata: () => ({ refetch: jest.fn() })
}))

jest.mock('./use-oid', () => () => jest.fn().mockResolvedValue('oid-123'))

jest.mock('./use-outstatic', () => ({
  useOutstatic: () => ({
    repoOwner: 'owner',
    repoSlug: 'repo',
    repoBranch: 'main',
    monorepoPath: '',
    session: null,
    ostContent: 'outstatic/content',
    gqlClient: { request: mockGqlRequest }
  })
}))

const rebuildSlugs = async (paths: string[], text: string) => {
  const replaceFile = jest.fn()
  ;(createCommitApi as jest.Mock).mockReturnValue({
    replaceFile,
    createInput: jest.fn()
  })
  mockGqlRequest.mockResolvedValue({
    repository: { fileMD: null, fileMDX: { text } }
  })
  mockRefetchCollections.mockResolvedValue({
    data: {
      collections: [{ path: '', slug: 'root' }],
      repository: {
        object: {
          entries: paths.map((path) => ({
            path,
            type: 'blob',
            object: { oid: path, commitUrl: 'https://example.com/commit/abc' }
          }))
        }
      }
    }
  })

  const { result } = renderHook(() => useRebuildMetadata())
  await act(async () => {
    await result.current({ toastId: 'test' })
  })

  const { metadata } = JSON.parse(replaceFile.mock.calls[0][1])
  return Object.fromEntries(
    metadata.map((doc: { slug: string; __outstatic: { path: string } }) => [
      doc.__outstatic.path,
      doc.slug
    ])
  )
}

describe('useRebuildMetadata', () => {
  it('uses the file name without its extension when there is no slug', async () => {
    const slugs = await rebuildSlugs(
      [
        'content/docs/faqs.md',
        'content/docs/custom-fields.mdx',
        'content/docs/guide.mdoc',
        'content/docs/release-v1.md-notes.mdx',
        'about.mdx'
      ],
      '---\ntitle: Test\n---\n'
    )

    expect(slugs).toEqual({
      'content/docs/faqs.md': 'faqs',
      'content/docs/custom-fields.mdx': 'custom-fields',
      'content/docs/guide.mdoc': 'guide',
      'content/docs/release-v1.md-notes.mdx': 'release-v1.md-notes',
      'about.mdx': 'about'
    })
  })

  it('keeps the slug from the frontmatter', async () => {
    const slugs = await rebuildSlugs(
      ['content/docs/index.mdx'],
      '---\nslug: getting-started\n---\n'
    )

    expect(slugs).toEqual({ 'content/docs/index.mdx': 'getting-started' })
  })
})
