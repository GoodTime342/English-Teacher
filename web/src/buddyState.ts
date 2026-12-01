// The first name of the learner's study buddy, for texts outside React that name the teacher. App sets it; it has no imports so tests can load it.
let name = 'Pip'
export const buddyName = () => name
export const setBuddyName = (n: string) => { name = n }
