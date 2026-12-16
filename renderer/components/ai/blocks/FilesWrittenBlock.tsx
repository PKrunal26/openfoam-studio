import { FileChips } from './MessageBlock'

export function FilesWrittenBlock({ files }: { files: string[] }) {
  if (files.length === 0) return null
  return (
    <div>
      <p className="t-eyebrow">Writing files · {files.length}</p>
      <FileChips files={files} />
    </div>
  )
}
