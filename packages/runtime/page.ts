// Bun's HTMLBundle type does not reflect the text import attribute.
import page from '../web/dist/index.html' with { type: 'text' }
export default page as unknown as string
