// 仅 ?cloud=1 使用专用模拟测试项目，默认仍使用本机数据。
// 此文件所有人可见，禁止放入数据库密码、secret 或 service_role 密钥。
window.SUPPORT_CONFIG = new URLSearchParams(location.search).get('cloud') === '1' ? {
  url: 'https://nzxkbtcebxewierhasgm.supabase.co',
  publishableKey: 'sb_publishable_FA7HeejLievM9iihpoLqHw_--ATRAWO'
} : { url: '', publishableKey: '' };
