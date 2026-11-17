import nodemailer from "nodemailer";

// console.log("SMTP_EMAIL ===>", process.env.SMTP_EMAIL);
// console.log("SMTP_PASSWORD ===>", process.env.SMTP_PASSWORD);

const getTransporter = () => {
  const email = process.env.SMTP_EMAIL || process.env.CONTACT_EMAIL;
  const pass = process.env.SMTP_PASSWORD ? process.env.SMTP_PASSWORD.replace(/\s+/g, "") : "";

  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: email,
      pass: pass,
    },
  });
};

export const sendMail = async ({
  to,
  subject,
  html,
}) => {
  const transporter = getTransporter();
  const senderEmail = process.env.SMTP_EMAIL || process.env.CONTACT_EMAIL;

  await transporter.sendMail({
    from: `"Chkudi OrderOS" <${senderEmail}>`,
    to,
    subject,
    html,
  });
};