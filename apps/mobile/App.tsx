import AsyncStorage from '@react-native-async-storage/async-storage'
import IconCheck from '@tabler/icons-react-native/IconCheck'
import IconCode from '@tabler/icons-react-native/IconCode'
import IconFolder from '@tabler/icons-react-native/IconFolder'
import IconPlus from '@tabler/icons-react-native/IconPlus'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'

const storageKey = 's3-code/mobile-projects/v1'
const initialProjects = ['Workspace']

function Workspace() {
  const [projects, setProjects] = useState(initialProjects)
  const [selected, setSelected] = useState(initialProjects[0])
  const [name, setName] = useState('')
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const candidate = name.trim()
  const canAdd = ready && !saving && Boolean(candidate) && !projects.includes(candidate)

  useEffect(() => {
    let active = true
    void AsyncStorage.getItem(storageKey).then((value) => {
      const saved: unknown = value === null ? initialProjects : JSON.parse(value)
      if (!Array.isArray(saved) || !saved.length || !saved.every((item) =>
        typeof item === 'string' && item.length > 0 && item.length <= 60)
        || new Set(saved).size !== saved.length) {
        throw new Error('Invalid project data')
      }
      if (!active) return
      setProjects(saved)
      setSelected(saved[0])
      setReady(true)
    }).catch(() => {
      if (active) setError('Could not load saved projects.')
    })
    return () => { active = false }
  }, [])

  async function addProject() {
    if (!canAdd) return
    setSaving(true)
    setError('')
    const next = [...projects, candidate]
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next))
      setProjects(next)
      setSelected(candidate)
      setName('')
    } catch {
      setError('Could not save the project.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <View style={styles.brandIcon}><IconCode size={25} color={colors.background} /></View>
          <Text style={styles.brandName}>S3 Code</Text>
        </View>

        <Text accessibilityRole="header" style={styles.heading}>Projects</Text>
        <Text style={styles.description}>Organize your projects on this device.</Text>

        <View style={styles.list}>
          {projects.map((project) => (
            <Pressable key={project} accessibilityRole="button"
              accessibilityState={{ selected: project === selected }}
              onPress={() => setSelected(project)}
              style={[styles.row, project === selected && styles.selectedRow]}>
              <IconFolder size={19} color={project === selected ? colors.accent : colors.muted} />
              <Text style={styles.rowName}>{project}</Text>
              {project === selected && <IconCheck size={18} color={colors.accent} />}
            </Pressable>
          ))}
        </View>

        <View style={styles.form}>
          <TextInput accessibilityLabel="Project name" placeholder="Project name"
            placeholderTextColor={colors.muted} maxLength={60} value={name}
            onChangeText={setName} onSubmitEditing={() => void addProject()}
            editable={ready && !saving} returnKeyType="done" style={styles.input} />
          <Pressable accessibilityRole="button" accessibilityLabel="Add project"
            accessibilityState={{ disabled: !canAdd }} disabled={!canAdd}
            onPress={() => void addProject()} style={[styles.add, !canAdd && styles.disabled]}>
            <IconPlus size={23} color={colors.background} />
          </Pressable>
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  )
}

export default function App() {
  return <SafeAreaProvider><Workspace /></SafeAreaProvider>
}

const colors = {
  background: '#282828', accent: '#fabd2f', surface: '#32302f',
  selected: '#3c3836', line: '#665c54', text: '#ebdbb2',
  muted: '#bdae93', error: '#ff8674',
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 38 },
  brandIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  brandName: { color: colors.text, fontSize: 21, fontWeight: '700' },
  heading: { color: colors.text, fontSize: 34, fontWeight: '700' },
  description: { color: colors.muted, fontSize: 15, marginTop: 7, marginBottom: 22 },
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 13, borderRadius: 10, backgroundColor: colors.surface },
  selectedRow: { backgroundColor: colors.selected },
  rowName: { flex: 1, color: colors.text, fontSize: 16 },
  form: { flexDirection: 'row', gap: 8, marginTop: 20 },
  input: { flex: 1, minHeight: 48, color: colors.text, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 10 },
  add: { width: 48, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  disabled: { opacity: 0.45 },
  error: { color: colors.error, marginTop: 12 },
})
