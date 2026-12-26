import { DeleteDocumentButton } from '@/components/delete-document-button'
import { TestWrapper } from '@/utils/tests/test-wrapper'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

const mutateAsyncMock = jest.fn()
const mockBlockDemoWrite = jest.fn(() => false)
const mockReplaceFile = jest.fn()
let mockMetadata: Record<string, unknown>[] = [{ slug: 'a-post' }]
let mockCollections = [{ slug: 'posts', path: 'outstatic/content/posts' }]
let mockSingletons: Record<string, unknown>[] = []

jest.mock('@/utils/hooks/use-demo-write-guard', () => ({
  useDemoWriteGuard: () => mockBlockDemoWrite
}))

jest.mock('@/components/ui/outstatic/upgrade-dialog-context', () => ({
  useUpgradeDialog: () => ({ openUpgradeDialog: jest.fn() })
}))

// Mock the useOstSession hook
jest.mock('@/utils/auth/hooks', () => ({
  useOstSession: () => ({
    session: {
      user: {
        username: 'avitorio'
      }
    },
    status: 'authenticated'
  })
}))

jest.mock('change-case', () => {
  return {
    split: (str: string) => str
  }
})

// Mock useOid hook
jest.mock('@/utils/hooks/use-oid', () => () => jest.fn().mockReturnValue('123'))
// Mock useGetMetadata hook
jest.mock('@/utils/hooks/use-get-metadata', () => ({
  useGetMetadata: () => ({
    refetch: async () =>
      Promise.resolve({
        data: { metadata: { metadata: mockMetadata }, commitUrl: '' }
      })
  })
}))

jest.mock('@/utils/hooks/use-create-commit', () => ({
  useCreateCommit: () => ({
    mutateAsync: mutateAsyncMock
  })
}))

jest.mock('@/utils/hooks/use-collections', () => ({
  useCollections: () => ({
    refetch: async () =>
      Promise.resolve({
        data: mockCollections
      })
  })
}))

jest.mock('@/utils/hooks/use-singletons', () => ({
  useSingletons: () => ({
    refetch: async () =>
      Promise.resolve({
        data: mockSingletons
      })
  })
}))

// Mock createCommitApi
jest.mock('@/utils/create-commit-api', () => ({
  createCommitApi: () => ({
    removeFile: jest.fn(),
    replaceFile: mockReplaceFile,
    createInput: jest.fn()
  })
}))

test('DeleteDocumentButton renders and operates correctly', async () => {
  mockBlockDemoWrite.mockImplementation(() => false)
  const onComplete = jest.fn()
  let resolveMutation!: (value: boolean) => void

  mutateAsyncMock.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        resolveMutation = resolve
      })
  )

  render(
    <TestWrapper>
      <DeleteDocumentButton
        slug={'a-post'}
        extension={'md'}
        disabled={false}
        collection="posts"
        onComplete={onComplete}
      />
    </TestWrapper>
  )

  // Check if button is in the document
  expect(screen.getByTitle('Delete document')).toBeInTheDocument()

  // Simulate clicking the delete button
  fireEvent.click(screen.getByTitle('Delete document'))

  // Check if modal shows up
  expect(screen.getByText('Delete Document')).toBeInTheDocument()

  const dialog = screen.getByRole('alertdialog')
  expect(dialog).toBeInTheDocument()

  // Simulate clicking the delete button in the modal
  fireEvent.click(screen.getByText('Delete'))

  expect(onComplete).not.toHaveBeenCalled()
  await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalled())

  await act(async () => {
    resolveMutation(true)
  })

  await waitFor(() => expect(onComplete).toHaveBeenCalled())

  // Simulate clicking the delete button
  fireEvent.click(screen.getByTitle('Delete document'))

  // Simulate clicking the cancel button in the modal
  fireEvent.click(screen.getByText('Cancel'))

  // Check if modal closes
  await waitFor(() =>
    expect(screen.queryByText('Delete Document')).not.toBeInTheDocument()
  )
})

test('DeleteDocumentButton closes its confirmation when demo writes are blocked', async () => {
  mutateAsyncMock.mockClear()
  mockBlockDemoWrite.mockImplementation((onBlocked?: () => void) => {
    onBlocked?.()
    return true
  })

  render(
    <TestWrapper>
      <DeleteDocumentButton slug="a-post" extension="md" collection="posts" />
    </TestWrapper>
  )

  fireEvent.click(screen.getByTitle('Delete document'))
  fireEvent.click(screen.getByText('Delete'))

  await waitFor(() =>
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  )
  expect(mutateAsyncMock).not.toHaveBeenCalled()
})

describe('metadata.json after a delete', () => {
  const entry = (collection: string, slug: string, path: string) => ({
    collection,
    slug,
    __outstatic: { path, hash: '', commit: '' }
  })

  const deleteAndGetPaths = async (collection: string, slug: string) => {
    render(
      <TestWrapper>
        <DeleteDocumentButton
          slug={slug}
          extension="md"
          collection={collection}
        />
      </TestWrapper>
    )

    fireEvent.click(screen.getByTitle('Delete document'))
    fireEvent.click(screen.getByText('Delete'))
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalled())

    const [, json] = mockReplaceFile.mock.calls.find(([path]) =>
      path.endsWith('/metadata.json')
    )!
    return JSON.parse(json).metadata.map((item: any) => item.__outstatic.path)
  }

  beforeEach(() => {
    mockReplaceFile.mockClear()
    mutateAsyncMock.mockReset()
    mutateAsyncMock.mockResolvedValue(true)
    mockBlockDemoWrite.mockImplementation(() => false)
    mockCollections = [
      { slug: 'docs', path: 'outstatic/content/docs' },
      { slug: 'v1-4', path: 'outstatic/content/v1.4' }
    ]
    mockSingletons = []
  })

  it('keeps a document with the same slug in another collection', async () => {
    mockMetadata = [
      entry('docs', 'faqs', 'outstatic/content/docs/faqs.md'),
      entry('v1-4', 'faqs', 'outstatic/content/v1.4/faqs.md')
    ]

    expect(await deleteAndGetPaths('docs', 'faqs')).toEqual([
      'outstatic/content/v1.4/faqs.md'
    ])
  })

  it('keeps a document with the same slug as a deleted singleton', async () => {
    mockSingletons = [
      { title: 'FAQs', slug: 'faqs', path: 'outstatic/content/faqs.md' }
    ]
    mockMetadata = [
      entry('docs', 'faqs', 'outstatic/content/docs/faqs.md'),
      entry('_singletons', 'faqs', 'outstatic/content/faqs.md')
    ]

    expect(await deleteAndGetPaths('_singletons', 'faqs')).toEqual([
      'outstatic/content/docs/faqs.md'
    ])
  })

  it('removes a rebuilt entry that stores the folder name as its collection', async () => {
    // "anything" is the monorepo path in the test wrapper
    mockCollections = [
      { slug: 'v1-4', path: 'anything/outstatic/content/v1.4' }
    ]
    mockMetadata = [
      entry('docs', 'faqs', '/outstatic/content/docs/faqs.md'),
      entry('v1.4', 'faqs', '/outstatic/content/v1.4/faqs.md')
    ]

    expect(await deleteAndGetPaths('v1-4', 'faqs')).toEqual([
      '/outstatic/content/docs/faqs.md'
    ])
  })

  it('removes a rebuilt entry when the collection folder is named like the monorepo folder', async () => {
    mockCollections = [
      { slug: 'help', path: 'anything/outstatic/content/anything' }
    ]
    mockMetadata = [
      entry('docs', 'faqs', '/outstatic/content/docs/faqs.md'),
      entry('anything', 'faqs', '/outstatic/content/anything/faqs.md')
    ]

    expect(await deleteAndGetPaths('help', 'faqs')).toEqual([
      '/outstatic/content/docs/faqs.md'
    ])
  })
})
