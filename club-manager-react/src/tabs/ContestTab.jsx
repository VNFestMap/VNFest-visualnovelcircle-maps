import React, { useEffect, useMemo, useState } from 'react';
import {
  Button, Card, Col, Empty, Form, Input, Modal, Row, Select, Statistic, Tag, Typography,
} from 'antd';
import { ArrowRightOutlined, PlusOutlined, SearchOutlined, TrophyOutlined } from '@ant-design/icons';
import { ErrorState, LoadingState, PageHeading } from '../components.jsx';
import {
  DEFAULT_CONTEST_RULES, contestErrorMessage, contestModeLabel,
  contestStatus, contestWorkbenchUrl, createContestApi,
} from '../contestStudio.js';
import { useClubManager } from '../context.jsx';

const { Text } = Typography;
const STATUS_FILTERS = [
  ['all', '全部状态'],
  ['active', '进行中'],
  ['draft', '筹备中'],
  ['paused', '已暂停'],
  ['completed', '已结束'],
];

const STAGE_STATUS_LABELS = {
  ready: '待开启',
  open: '进行中',
  settled: '已结算',
  tie: '待处理平票',
  closed: '已结束',
};

function eventProgress(event) {
  if (event.status === 'draft') {
    return event.rules?.reviewed ? '配置已检查，等待发布' : '正在配置活动规则';
  }
  const stage = (event.stages || []).find((item) => item.id === event.current) || event.stages?.at(-1);
  if (!stage) return event.status === 'completed' ? '活动已结束' : '准备当前阶段';
  const label = STAGE_STATUS_LABELS[stage.status] || '进行中';
  return `${stage.name} · ${event.status === 'paused' ? '已暂停' : label}`;
}

export default function ContestTab() {
  const { selected, selectedKey, refreshVersion, messageApi } = useClubManager();
  const club = Number(selected?.clubId ?? selected?.club_id ?? selected?.id ?? String(selectedKey).split('|')[0]);
  const country = selected?.country || String(selectedKey).split('|')[1] || 'china';
  const api = useMemo(() => createContestApi(club, country), [club, country]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [listRevision, setListRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm] = Form.useForm();

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('event')) return;
    url.searchParams.delete('event');
    window.history.replaceState({ ...(window.history.state || {}), contestEvent: null }, '', url);
  }, []);

  useEffect(() => {
    if (!club || club < 1) {
      setEvents([]);
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError('');
    (async () => {
      await api.bootstrap();
      const rows = await api.get(`events?manage=1&club_id=${encodeURIComponent(club)}&country=${encodeURIComponent(country)}`);
      const detailed = await Promise.all(rows.map((row) => api.get(`events/${encodeURIComponent(row.id)}/manage`)));
      if (active) setEvents(detailed.filter((item) => item.type === 'twelve' || item.type === 'moe'));
    })().catch((loadError) => {
      if (active) setError(contestErrorMessage(loadError, '赛事活动加载失败'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [api, club, country, refreshVersion, listRevision]);

  const openCreate = () => {
    createForm.setFieldsValue({ type:'twelve', title: '年度十二器' });
    setCreateOpen(true);
  };

  const createEvent = async ({ title, type }) => {
    setCreating(true);
    try {
      const now = Math.floor(Date.now() / 1000);
      const created = await api.post('events', {
        title: title.trim(),
        type,
        deadline: now + 604800,
        round_seconds: 259200,
        rules: type==='moe' ? { ...DEFAULT_CONTEST_RULES, module:'bracket', count:32, pools:2, minimum:3, max_select:8, mode:'votes', identity:'account' } : { ...DEFAULT_CONTEST_RULES },
      });
      messageApi.success('活动草稿已创建，正在进入活动中控');
      window.location.assign(contestWorkbenchUrl(created));
    } catch (createError) {
      messageApi.error(contestErrorMessage(createError));
      setCreating(false);
    }
  };

  if (!club || club < 1) {
    return (
      <section className="cm-page" data-component="赛事活动">
        <PageHeading title="赛事活动" description="创建赛事活动，并在独立中控平台完成后续筹备与运行。" />
        <Empty description="请先选择一个同好会，再管理赛事活动。" />
      </section>
    );
  }
  if (loading) return <LoadingState label="正在加载赛事活动…" />;
  if (error) return <ErrorState description={error} onRetry={() => setListRevision((value) => value + 1)} />;

  const ongoing = events.filter((event) => event.status === 'active' || event.status === 'paused').length;
  const preparing = events.filter((event) => event.status === 'draft').length;
  const finished = events.filter((event) => event.status === 'completed').length;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = events.filter((event) => {
    if (status !== 'all' && event.status !== status) return false;
    if (!normalizedQuery) return true;
    return `${event.title || ''} ${contestModeLabel(event)}`.toLowerCase().includes(normalizedQuery);
  });
  const hasFilters = Boolean(normalizedQuery) || status !== 'all';

  return (
    <section className="cm-page cm-contest-manager" data-component="同好会赛事活动">
      <PageHeading
        title="赛事活动"
        description="新建一届活动，或进入对应活动的中控平台继续筹备和运行。"
        action={<Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建活动</Button>}
      />

      <Row gutter={[12, 12]} className="cm-stat-row">
        <Col xs={12} md={6}><Statistic title="全部活动" value={events.length} /></Col>
        <Col xs={12} md={6}><Statistic title="进行中" value={ongoing} /></Col>
        <Col xs={12} md={6}><Statistic title="筹备中" value={preparing} /></Col>
        <Col xs={12} md={6}><Statistic title="已结束" value={finished} /></Col>
      </Row>

      <Card className="cm-toolbar cm-contest-toolbar">
        <div className="cm-contest-toolbar-controls">
          <Input
            className="cm-contest-toolbar-search"
            allowClear
            aria-label="搜索活动"
            prefix={<SearchOutlined />}
            placeholder="搜索活动名称或赛制"
            value={query}
            onChange={(changeEvent) => setQuery(changeEvent.target.value)}
          />
          <Select
            className="cm-contest-toolbar-status"
            aria-label="按活动状态筛选"
            value={status}
            onChange={setStatus}
            options={STATUS_FILTERS.map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="cm-contest-toolbar-meta" aria-live="polite">
          <span>{hasFilters ? `显示 ${filtered.length} / ${events.length} 场` : `共 ${events.length} 场活动`}</span>
          {hasFilters && (
            <Button
              type="text"
              className="cm-contest-toolbar-clear"
              onClick={() => { setQuery(''); setStatus('all'); }}
            >
              清除筛选
            </Button>
          )}
        </div>
      </Card>

      {filtered.length ? (
        <Row gutter={[16, 16]}>
          {filtered.map((event, index) => {
            const state = contestStatus(event);
            const activeEntries = (event.entries || []).filter((entry) => entry.status === 'active').length;
            return (
              <Col xs={24} md={12} xl={8} key={event.id} className="cm-contest-card-col" style={{ '--i': Math.min(index, 6) }}>
                <Card className="cm-contest-card">
                  <div className="cm-contest-card-top">
                    <span className="cm-contest-kind"><TrophyOutlined /> {event.type==='moe'?'萌战':'十二器'}</span>
                    <Tag color={state.color}>{state.label}</Tag>
                  </div>
                  <div className="cm-contest-card-copy">
                    <h3>{event.title}</h3>
                    <Text type="secondary">{contestModeLabel(event)} · {event.rules?.members_only ? '仅本会成员' : '所有登录用户'}</Text>
                  </div>
                  <div className="cm-contest-card-progress">
                    <div>
                      <span>当前进度</span>
                      <strong>{eventProgress(event)}</strong>
                    </div>
                    <div>
                      <span>{event.type==='moe'?'候选角色':'候选作品'}</span>
                      <strong>{activeEntries} {event.type==='moe'?'名':'部'}</strong>
                    </div>
                  </div>
                  <div className="cm-contest-card-meta">
                    <span>主办</span>
                    <strong>{event.club_name || '本同好会'}</strong>
                  </div>
                  <div className="cm-contest-card-actions">
                    <Button type="primary" icon={<ArrowRightOutlined />} onClick={() => window.location.assign(contestWorkbenchUrl(event))}>
                      进入活动中控
                    </Button>
                  </div>
                </Card>
              </Col>
            );
          })}
        </Row>
      ) : (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={hasFilters ? '没有符合条件的活动' : '本会还没有赛事活动'}
          >
            {hasFilters ? (
              <Button onClick={() => { setQuery(''); setStatus('all'); }}>清空筛选</Button>
            ) : (
              <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>新建活动</Button>
            )}
          </Empty>
        </Card>
      )}

      <Modal
        title="新建赛事活动"
        open={createOpen}
        onOk={() => createForm.submit()}
        onCancel={() => setCreateOpen(false)}
        okText="创建并进入中控"
        cancelText="取消"
        confirmLoading={creating}
        destroyOnHidden
      >
        <Form form={createForm} layout="vertical" onFinish={createEvent} initialValues={{ type:"twelve", title: "年度十二器" }}>
          <Form.Item name="type" label="活动类型"><Select options={[{value:"twelve",label:"十二器 · 作品评选"},{value:"moe",label:"萌战 · 角色对决"}]} onChange={type=>{if(["年度十二器","年度萌战"].includes(createForm.getFieldValue("title")))createForm.setFieldValue("title",type==="moe"?"年度萌战":"年度十二器")}}/></Form.Item>
          <Form.Item
            name="title"
            label="活动名称"
            rules={[{ required: true, whitespace: true, message: '请填写活动名称' }]}
          >
            <Input maxLength={240} placeholder="输入活动名称" autoFocus />
          </Form.Item>
          <Text type="secondary">创建后将直接进入独立活动中控，继续设置规则、名单、参与方式并发布。</Text>
        </Form>
      </Modal>
    </section>
  );
}
