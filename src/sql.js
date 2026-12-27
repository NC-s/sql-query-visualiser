'use strict';
const QuerySql = ((cfg) => {
  // Only allow-listed UI values can enter a batch. Never interpolate URL text.
  function build(state,expected,{control=false}={}){
    for(const [key,opts] of Object.entries(cfg.choices)){
      if(!opts.includes(state[key])) throw new RangeError('Invalid setting: '+key);
    }
    if(!Number.isInteger(expected) || expected<0 || expected>state.size) throw new RangeError('Invalid count');
    const {branch,min,key,skew,size,cover}=state;
    const cols='order_id, branch_id, total_hkd';
    const table='#NcsQueryLabOrders';
    const conditions=[];
    if(branch) conditions.push('branch_id = '+branch);
    if(min) conditions.push('total_hkd >= '+min);
    const where=conditions.length?'\nWHERE '+conditions.join('\n  AND '):'';
    const keyFields=[...key].map(k=>cfg.keys[k]).join(', ');
    const included=['order_id',...Object.keys(cfg.keys).filter(k=>!key.includes(k)).map(k=>cfg.keys[k])].join(', ');
    const ddl=(wide)=>'CREATE NONCLUSTERED INDEX '+(wide?'ix_covered':'ix_keys')+'\nON '+table+' ('+keyFields+')'+(wide?'\nINCLUDE ('+included+')':'')+';';
    const select=hint=>'SELECT '+cols+'\nFROM '+table+(hint?' WITH (INDEX('+hint+'))':'')+where+'\nOPTION (RECOMPILE);';
    const preview=ddl(cover)+'\n\n'+select(cover?'ix_covered':'ix_keys');
    const spec='(order_id int NOT NULL, branch_id int NOT NULL, total_hkd int NOT NULL)';
    const branches=cfg.profiles[skew].map((limit,i)=>'      WHEN @draw < '+limit+' * @scale THEN '+(i+1)).join('\n');
    const run=(target,hint,label)=>[
      "PRINT '"+label+"';",
      'SET STATISTICS IO ON;',
      'SET STATISTICS TIME ON;',
      'SET STATISTICS XML ON;',
      'INSERT INTO @'+target,
      select(hint),
      'SET STATISTICS XML OFF;',
      'SET STATISTICS TIME OFF;',
      'SET STATISTICS IO OFF;'
    ].join('\n');
    // The companion batch adds a freely chosen plan at the point when
    // ix_keys exists but ix_covered does not. The original four cases stay
    // byte-identical to the batch used to capture measurements.json.
    const targets=control?['keychoice','narrow','covered','automatic']:['narrow','covered','automatic'];
    const count=control?'five':'four';
    const verify=targets.map(target=>
      'IF (SELECT COUNT(*) FROM @'+target+') <> @expected\n   OR EXISTS (SELECT * FROM @baseline EXCEPT SELECT * FROM @'+target+')\n   OR EXISTS (SELECT * FROM @'+target+' EXCEPT SELECT * FROM @baseline)\n   THROW 51002, \'Unexpected results in '+target+' plan.\', 1;').join('\n');
    const batch=[
      '-- SQL Query Visualiser | SQL Server 2016+ | Run the entire batch in a fresh session.',
      '-- Uses a local temporary heap and table variables only. No permanent objects.',
      '-- Use a test database with SHOWPLAN permission. Keep Include Actual Execution Plan OFF (Ctrl+M toggles it).',
      '-- Run once (F5). Save each of '+count+' STATISTICS XML results as a separate .sqlplan or .xml file.',
      '-- Messages shows STATISTICS IO and TIME. Compare execution times separately from compilation.',
      '-- Browser counts model distinct fixed-capacity pages. Do not expect equal IO figures.',
      '-- Each measured query writes to a separate table variable for result comparison.',
      '-- Read the statistics for #NcsQueryLabOrders. Index builds are outside the measured statements.',
      '-- Rows '+size+' | Profile '+skew+' | Focus '+(cover?'covering':'key-only')+' index.',
      '',
      "IF OBJECT_ID('tempdb.."+table+"') IS NOT NULL",
      "   THROW 51000, 'Temporary name in use. Start a new session.', 1;",
      'DECLARE @hadNoCount int = @@OPTIONS & 512;',
      'SET NOCOUNT ON;',
      'DECLARE @expected int = '+expected+', @n int = '+size+', @i int = 0;',
      'DECLARE @scale bigint = 4294967296, @seed bigint = 20261225, @draw bigint;',
      'DECLARE @baseline TABLE '+spec+';',
      ...(control?['DECLARE @keychoice TABLE '+spec+';']:[]),
      'DECLARE @narrow TABLE '+spec+';',
      'DECLARE @covered TABLE '+spec+';',
      'DECLARE @automatic TABLE '+spec+';',
      '',
      'BEGIN TRY',
      'CREATE TABLE '+table+' '+spec+';',
      '-- Use the same two integer draws per order as the offline model.',
      'WHILE @i < @n',
      'BEGIN',
      '    SET @seed = (1664525 * @seed + 1013904223) % @scale;',
      '    SET @draw = @seed * '+cfg.denominator(skew)+';',
      '    SET @seed = (1664525 * @seed + 1013904223) % @scale;',
      '    INSERT INTO '+table+' ('+cols+')',
      '    VALUES (100001 + @i, CASE',
      branches,
      '      ELSE 6 END, 1 + (@seed * 999 / @scale));',
      '    SET @i = @i + 1;',
      'END;',
      '',
      run('baseline',null,'1. Before indexing | heap'),
      "IF (SELECT COUNT(*) FROM @baseline) <> @expected THROW 51001, 'Unexpected reference count.', 1;",
      '',
      ddl(false),
      ...(control?[run('keychoice',null,'2a. Key-only index available | optimiser choice'),'']:[]),
      run('narrow','ix_keys',(control?'2b':'2')+'. Key-only index | forced for comparison'),
      '',
      ddl(true),
      run('covered','ix_covered','3. Covering index | forced for comparison'),
      '',
      run('automatic',null,'4. After indexing | optimiser choice'),
      '',
      verify,
      "SELECT @n AS source_rows, @expected AS matching_orders, 'All "+count+" result sets agree' AS verification;",
      'DROP TABLE '+table+';',
      'IF @hadNoCount = 0 SET NOCOUNT OFF;',
      'END TRY',
      'BEGIN CATCH',
      '    SET STATISTICS XML OFF;',
      '    SET STATISTICS TIME OFF;',
      '    SET STATISTICS IO OFF;',
      "    IF OBJECT_ID('tempdb.."+table+"') IS NOT NULL DROP TABLE "+table+';',
      '    IF @hadNoCount = 0 SET NOCOUNT OFF;',
      '    THROW;',
      'END CATCH;',
      ''
    ].join('\n');
    return {preview,batch};
  }
  return {build};
})(typeof module==='undefined'?QueryScenarios:require('./scenarios.js'));
if(typeof module!=='undefined') module.exports=QuerySql;
