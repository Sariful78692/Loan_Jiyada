document.addEventListener("DOMContentLoaded", function () {
  generateGoldApplicationId();
});

async function generateGoldApplicationId() {
  const appNoField = document.getElementById("goldAppNo");
  
  if (!appNoField) return;

  // ইনস্ট্যান্ট দেখানোর জন্য একটি ডিফল্ট সেট করে দেওয়া
  appNoField.value = "AppGold-1";
  appNoField.readOnly = true;

  try {
    const data = await fetchAppData("gold_application_no");
    appNoField.value = data.nextApplicationNo || "AppGold-1";
  } catch (err) {
    console.error("Could not fetch latest application number, using default.", err);
  }
}
