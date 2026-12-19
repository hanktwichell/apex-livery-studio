/**
 * The release stage shown in the app and used for release tags and titles ("alpha-130").
 * Change this one line to move stages: 'alpha' now, 'beta' once friends with the game get
 * access, '' for the full release. The Build workflow reads it from this file, so keep it a
 * plain single-quoted string.
 */
export const RELEASE_STAGE: 'alpha' | 'beta' | '' = 'alpha'

/**
 * Last day an alpha or beta build runs, as YYYY-MM-DD on the user's clock (Hank, Dec 18: the
 * alpha stops working after January 15). After it the app says where to get a newer build and
 * quits. Move the date when a new test round starts; '' turns this off. The full release ('')
 * never expires.
 */
export const TEST_BUILD_LAST_DAY = '2027-01-15'

/** Where testers download the newest build. */
export const DOWNLOAD_PAGE = 'https://hanktwichell.github.io/liveryhaus-distribution/'
