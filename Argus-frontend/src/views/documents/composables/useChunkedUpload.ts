import { ref } from 'vue'
import {
  completeDocumentUpload,
  initDocumentUpload,
  uploadDocumentChunk,
} from '@/api/document'
import { extractApiError } from '@/api/http'

const CHUNK_SIZE = 5 * 1024 * 1024

type UploadStage = '' | 'hashing' | 'init' | 'uploading' | 'completing'

export function useChunkedUpload() {
  const isUploading = ref(false)
  const progress = ref(0)
  const error = ref('')
  const stage = ref<UploadStage>('')
  const hashingProgress = ref('')
  const chunkProgress = ref({ uploaded: 0, total: 0 })

  let controller: AbortController | null = null

  function reset() {
    controller?.abort()
    controller = null
    isUploading.value = false
    progress.value = 0
    error.value = ''
    stage.value = ''
    hashingProgress.value = ''
    chunkProgress.value = { uploaded: 0, total: 0 }
  }

  function cancel() {
    if (!isUploading.value) return
    controller?.abort()
    error.value = '上传已取消'
  }

  function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  }

  async function sha256(data: Blob | ArrayBuffer): Promise<string> {
    const subtle = globalThis.crypto?.subtle
    if (!subtle) {
      throw new Error('当前环境不支持 Web Crypto，请使用 HTTPS 或 localhost 访问')
    }

    const buffer = data instanceof ArrayBuffer ? data : await data.arrayBuffer()
    return toHex(await subtle.digest('SHA-256', buffer))
  }

  async function uploadFile(file: File, groupId: number): Promise<number> {
    reset()
    controller = new AbortController()
    const signal = controller.signal

    isUploading.value = true
    error.value = ''

    try {
      stage.value = 'hashing'
      hashingProgress.value = '正在计算文件指纹...'
      const fileHash = await sha256(file)
      hashingProgress.value = '文件指纹计算完成'

      stage.value = 'init'
      const chunkCount = Math.ceil(file.size / CHUNK_SIZE)
      const initResult = await initDocumentUpload(
        {
          groupId,
          fileName: file.name,
          fileSize: file.size,
          contentType: file.type || 'application/octet-stream',
          fileHash,
          chunkSize: CHUNK_SIZE,
          chunkCount,
        },
        signal,
      )

      if (initResult.instantUpload) {
        if (initResult.documentId === null) {
          throw new Error('秒传成功但未返回文档 ID')
        }
        progress.value = 100
        return initResult.documentId
      }

      const uploadId = initResult.uploadId
      if (!uploadId) {
        throw new Error('初始化上传失败：未返回 uploadId')
      }

      const effectiveChunkSize = initResult.chunkSize ?? CHUNK_SIZE
      const effectiveChunkCount = initResult.chunkCount ?? chunkCount
      const uploaded = new Set(initResult.uploadedChunks ?? [])
      chunkProgress.value = { uploaded: uploaded.size, total: effectiveChunkCount }
      progress.value = Math.round((uploaded.size / effectiveChunkCount) * 100)

      stage.value = 'uploading'
      for (let index = 0; index < effectiveChunkCount; index++) {
        if (uploaded.has(index)) continue

        const start = index * effectiveChunkSize
        const end = Math.min(start + effectiveChunkSize, file.size)
        const chunk = file.slice(start, end)
        const chunkHash = await sha256(chunk)

        await uploadDocumentChunk(
          {
            uploadId,
            chunkIndex: index,
            chunkHash,
            chunk,
          },
          (loaded) => {
            if (end > start) {
              const uploadedBytes = Math.min(start + loaded, file.size)
              progress.value = Math.min(99, Math.round((uploadedBytes / file.size) * 100))
            }
          },
          signal,
        )

        uploaded.add(index)
        chunkProgress.value = { uploaded: uploaded.size, total: effectiveChunkCount }
        progress.value = Math.round((uploaded.size / effectiveChunkCount) * 100)
      }

      stage.value = 'completing'
      const documentId = await completeDocumentUpload(uploadId, signal)
      progress.value = 100
      return documentId
    } catch (err) {
      error.value = signal.aborted ? '上传已取消' : extractApiError(err, '分片上传失败')
      throw err
    } finally {
      isUploading.value = false
      stage.value = ''
      hashingProgress.value = ''
      controller = null
    }
  }

  return {
    isUploading,
    progress,
    error,
    stage,
    hashingProgress,
    chunkProgress,
    uploadFile,
    cancel,
    reset,
  }
}
