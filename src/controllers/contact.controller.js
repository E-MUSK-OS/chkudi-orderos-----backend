import { sendMail } from "../mailer/mailer.js";

export const sendContactInquiry = async (req, res) => {
  try {
    const { name, email, message } = req.body;

    if (!name || !email || !message) {
      return res.status(400).json({
        success: false,
        message: "Please fill in all required fields (Full Name, Work Email, Message).",
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address.",
      });
    }

    const targetRecipient = process.env.CONTACT_EMAIL || process.env.SMTP_EMAIL;

    if (!targetRecipient) {
      return res.status(500).json({
        success: false,
        message: "Recipient contact email is not configured in server environment.",
      });
    }

    const inquiryHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #E7E0D2; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
        <div style="background: #080B11; padding: 24px; text-align: center;">
          <h1 style="color: #E8C170; font-size: 20px; margin: 0; text-transform: uppercase; letter-spacing: 2px;">
            Chakudee OrderOS
          </h1>
          <p style="color: #94a3b8; font-size: 12px; margin: 6px 0 0 0; text-transform: uppercase; letter-spacing: 1px;">
            New Website Contact Inquiry
          </p>
        </div>
        <div style="padding: 28px 24px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr>
              <td style="padding: 10px 0; color: #64748b; font-weight: bold; width: 120px;">Sender Name:</td>
              <td style="padding: 10px 0; color: #0f172a; font-weight: 600;">${name}</td>
            </tr>
            <tr>
              <td style="padding: 10px 0; color: #64748b; font-weight: bold;">Sender Email:</td>
              <td style="padding: 10px 0; color: #0f172a;"><a href="mailto:${email}" style="color: #B88728; text-decoration: none; font-weight: 600;">${email}</a></td>
            </tr>
            <tr>
              <td style="padding: 12px 0 6px 0; color: #64748b; font-weight: bold;" colspan="2">Message:</td>
            </tr>
            <tr>
              <td style="padding: 0; color: #0f172a;" colspan="2">
                <div style="background: #faf8f5; border: 1px solid #f1ece4; border-radius: 8px; padding: 14px; white-space: pre-wrap; line-height: 1.6; font-size: 14px;">
                  ${message}
                </div>
              </td>
            </tr>
          </table>
          <div style="margin-top: 24px; padding-top: 20px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
            Sent automatically from Chakudee OrderOS Landing Page • ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
          </div>
        </div>
      </div>
    `;

    await sendMail({
      to: targetRecipient,
      subject: `New OrderOS Inquiry from ${name} (${email})`,
      html: inquiryHtml,
    });

    return res.status(200).json({
      success: true,
      message: "Your inquiry has been sent successfully! Our team will contact you shortly.",
    });
  } catch (error) {
    console.error("Contact inquiry send error:", error);
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to send email inquiry.",
    });
  }
};
