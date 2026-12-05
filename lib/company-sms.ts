/**
 * Company SMS — feature toggle per company, credentials from platform Admin Settings.
 */
export {
  sendCompanySMS,
  findCompanyIdByClientPhone as findCompanyIdByTwilioTo,
} from "@/lib/platform-messaging"
