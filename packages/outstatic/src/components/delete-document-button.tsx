import { MDExtensions } from '@/types'
import { createCommitApi } from '@/utils/create-commit-api'
import { createOutstaticCommitMessage } from '@/utils/commit-message'
import { hashFromUrl } from '@/utils/hash-from-url'
import { useCreateCommit } from '@/utils/hooks/use-create-commit'
import { useGetMetadata } from '@/utils/hooks/use-get-metadata'
import useOid from '@/utils/hooks/use-oid'
import { useOutstatic } from '@/utils/hooks/use-outstatic'
import { stringifyMetadata } from '@/utils/metadata/stringify'
import type { OutstaticSchema } from '@/utils/metadata/types'
import { Trash } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/shadcn/button'
import { SpinnerIcon } from '@/components/ui/outstatic/spinner-icon'
import { toast } from 'sonner'
import { useGetDocuments } from '@/utils/hooks/use-get-documents'
import { useCollections } from '@/utils/hooks/use-collections'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/shadcn/alert-dialog'
import { useSingletons } from '@/utils/hooks/use-singletons'
import { useDemoWriteGuard } from '@/utils/hooks/use-demo-write-guard'

type DeleteDocumentButtonProps = {
  slug: string
  extension: MDExtensions
  disabled?: boolean
  onComplete?: () => void | Promise<void>
  collection: string
  className?: string
  icon?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  showTrigger?: boolean
  status?: 'draft' | 'published'
  title?: string
}

const trimLeadingSlash = (path = '') => path.replace(/^\/+/, '')

export const DeleteDocumentButton = ({
  slug,
  extension,
  disabled = false,
  onComplete = () => {},
  collection,
  className,
  icon = true,
  open,
  onOpenChange,
  showTrigger = true,
  status,
  title
}: DeleteDocumentButtonProps) => {
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = open !== undefined
  const showDeleteModal = isControlled ? open : internalOpen
  const setShowDeleteModal = (next: boolean) => {
    if (!isControlled) setInternalOpen(next)
    onOpenChange?.(next)
  }
  const [deleting, setDeleting] = useState(false)
  const { repoOwner, repoSlug, repoBranch, monorepoPath, ostContent, session } =
    useOutstatic()
  const blockDemoWrite = useDemoWriteGuard()
  const fetchOid = useOid()

  const mutation = useCreateCommit()

  const { refetch: refetchDocuments } = useGetDocuments({ enabled: false })
  const { refetch: refetchMetadata } = useGetMetadata({ enabled: false })
  const { refetch: refetchCollections } = useCollections({ enabled: false })
  const { refetch: refetchSingletons } = useSingletons({ enabled: false })
  const isSingleton = collection === '_singletons'

  const deleteDocument = async (slug: string) => {
    if (blockDemoWrite(() => setShowDeleteModal(false))) {
      return
    }

    setDeleting(true)
    try {
      const [{ data }, oid, { data: documents }] = await Promise.all([
        refetchMetadata(),
        fetchOid(),
        isSingleton ? refetchSingletons() : refetchCollections()
      ])

      if (!data) throw new Error('Failed to fetch metadata')
      if (!oid) throw new Error('Failed to fetch oid')
      if (!documents) throw new Error('Failed to fetch schema')
      const { metadata, commitUrl } = data
      const owner = repoOwner || session?.user?.login || ''

      const capi = createCommitApi({
        message: createOutstaticCommitMessage({
          scope: 'content',
          action: 'delete',
          status,
          label: title?.trim() || slug
        }),
        owner,
        oid: oid ?? '',
        name: repoSlug,
        branch: repoBranch
      })

      const document = documents.find(
        (col) => col.slug === (isSingleton ? slug : collection)
      )

      const { path } = document ?? {}

      if (!path) throw new Error('Failed to fetch path or directory')

      // remove post markdown file
      const deletedPath = isSingleton ? path : `${path}/${slug}.${extension}`
      capi.removeFile(deletedPath)

      // For singletons, remove from singletons.json and delete schema.json
      if (isSingleton) {
        const singletonsArray = documents as Array<{
          title: string
          slug: string
          path?: string
        }>
        const updatedSingletons = singletonsArray.filter((s) => s.slug !== slug)
        capi.replaceFile(
          `${ostContent}/singletons.json`,
          JSON.stringify(updatedSingletons, null, 2) + '\n'
        )

        // Delete the schema.json file
        capi.removeFile(`${ostContent}/_singletons/${slug}.schema.json`)
      }

      // remove post from metadata.json
      metadata.generated = new Date().toISOString()
      metadata.commit = hashFromUrl(commitUrl)
      // Slugs are only unique within a collection, and a metadata rebuild stores
      // the folder name as the collection, so match on the file path as well.
      const deletedMetadataPath = trimLeadingSlash(
        deletedPath.replace(monorepoPath, '')
      )
      const newMeta = metadata.metadata.filter(
        (post) =>
          !(post.slug === slug && post.collection === collection) &&
          trimLeadingSlash(
            (post as Partial<OutstaticSchema>).__outstatic?.path
          ) !== deletedMetadataPath
      )
      capi.replaceFile(
        `${ostContent}/metadata.json`,
        stringifyMetadata({ ...metadata, metadata: newMeta })
      )

      const input = capi.createInput()

      toast.promise(mutation.mutateAsync(input), {
        loading: 'Deleting document...',
        success: async () => {
          refetchDocuments()
          if (isSingleton) {
            await refetchSingletons()
          }
          await onComplete?.()
          return 'Document deleted successfully'
        },
        error: 'Failed to delete document'
      })
      setShowDeleteModal(false)
    } catch (error) {
      console.log(error)
    }
  }

  return (
    <>
      {showTrigger ? (
        <Button
          onClick={() => setShowDeleteModal(true)}
          type="button"
          disabled={disabled}
          className={className}
          title="Delete document"
          size={icon ? 'icon' : 'default'}
          variant={icon ? 'ghost' : 'destructive'}
        >
          {icon ? <span className="sr-only">Delete document</span> : null}
          {icon ? (
            <Trash className="stroke-foreground" />
          ) : (
            <span>Delete Document</span>
          )}
        </Button>
      ) : null}
      <AlertDialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Document</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this document? This action cannot
              be&nbsp;undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setShowDeleteModal(false)}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                deleteDocument(slug)
              }}
            >
              {deleting ? (
                <>
                  <SpinnerIcon className="text-background mr-2" />
                  Deleting
                </>
              ) : (
                'Delete'
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
