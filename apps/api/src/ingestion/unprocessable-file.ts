/** The file itself is the problem, so trying again won't help. The message is shown to the user. */
export class UnprocessableFile extends Error {
  override readonly name = 'UnprocessableFile';
}
