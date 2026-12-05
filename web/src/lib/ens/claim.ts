/** The message a winner signs to claim a name (checked by the Worker, signed in the browser). */
export const claimMessage = (label: string, parent: string, address: string) =>
  `Hookline: claim ${label}.${parent} for ${address.toLowerCase()}`;
