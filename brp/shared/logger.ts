

export class Logger {
  private prefix: string;

  constructor(prefix?: string) {
    this.prefix = prefix ?? "";
  }

  error(message: string) {
    console.error(`${this.prefix}${message}`);
  }

  log(message: string) {
    console.log(`${this.prefix}${message}`);

  }

}
