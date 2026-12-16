/**
 * Project-grid thumbnails: a 16:10 JPEG cut from the results viewport. The
 * server stores one per project (PUT /api/projects/:id/thumbnail, JPEG only,
 * 512 KB cap), so captures are cropped to cover and kept small.
 */
export const THUMBNAIL_SIZE = { width: 640, height: 400 }

export async function toThumbnail(pngDataUrl: string, { width, height } = THUMBNAIL_SIZE): Promise<string> {
  const image = new Image()
  image.src = pngDataUrl
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')
  // Cover: scale the capture to fill the frame and crop the overflow evenly.
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
  const drawWidth = image.naturalWidth * scale
  const drawHeight = image.naturalHeight * scale
  context.fillStyle = '#f4f7f7'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
  return canvas.toDataURL('image/jpeg', 0.84)
}
