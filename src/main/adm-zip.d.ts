declare module 'adm-zip' {
  interface ZipEntry {
    entryName: string
    isDirectory: boolean
    getData(): Buffer
  }

  class AdmZip {
    constructor(path?: string | Buffer)
    getEntry(name: string): ZipEntry | null
    getEntries(): ZipEntry[]
  }

  export default AdmZip
}
