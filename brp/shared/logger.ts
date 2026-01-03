

export class Logger {
  private prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  log(message: string) {
    console.log(`${this.prefix}${message}`);
  }
  error(message: string) {
    console.error(`${this.prefix}${message}`);
  }
  fatalError(message: string): never {
    console.error(`${this.prefix}${message}`);
    process.exit(1);
  }
}
