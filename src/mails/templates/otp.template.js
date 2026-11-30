export const otpTemplate = ({
  fullName,
  otp,
  title,
  message,
}) => {
  return `
<!DOCTYPE html>
<html>

<head>
<meta charset="UTF-8">

<style>

body{
    margin:0;
    padding:0;
    background:#f5f5f5;
    font-family:Arial,sans-serif;
}

.container{
    width:600px;
    margin:auto;
    background:#ffffff;
}

.header{
    background:#111827;
    color:#ffffff;
    padding:30px;
    text-align:center;
}

.content{
    padding:40px;
}

.otp-box{
    text-align:center;
    margin:28px 0 10px 0;
}

.otp{
    display:inline-block;
    padding:14px 28px;
    background:#f8fafc;
    border:1px solid #cbd5e1;
    border-radius:8px;
    font-size:34px;
    font-weight:bold;
    letter-spacing:8px;
    text-align:center;
    color:#2563eb;
    user-select:all;
    -webkit-user-select:all;
    -moz-user-select:all;
}

.copy-hint{
    text-align:center;
    color:#64748b;
    font-size:12px;
    margin:0 0 26px 0;
}

.footer{
    padding:30px;
    text-align:center;
    color:#777;
    font-size:13px;
}

</style>

</head>

<body>

<div class="container">

<div class="header">

<h1>Chkudi OrderOS</h1>

</div>

<div class="content">

<h2>Hello ${fullName},</h2>

<p>

${message || "Use the OTP below to verify your email."}

</p>

<div class="otp-box">
  <div class="otp">${otp}</div>
</div>

<p class="copy-hint">
  Click or tap the code above to select and copy it.
</p>

<p>

This OTP is valid for only <b>5 minutes</b>.

</p>

<p>

If you didn't request this code,
you can safely ignore this email.

</p>

</div>

<div class="footer">

© ${new Date().getFullYear()} Chkudi OrderOS

</div>

</div>

</body>

</html>
`;
};
